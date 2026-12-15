// Where the three retry stories meet. One `call()` is one user action:
//
//   * its Idempotency-Key is minted once and sent on every attempt, with the same body, so the
//     server's idempotency gate replays the first result instead of acting twice;
//   * a call that needs a session and holds no token refreshes before it is sent, and one that
//     still 401s buys exactly one refresh-and-retry; the refresh is single-flight across every
//     call in the process, so twenty requests that all want a token produce one refresh;
//   * everything else a repeat can fix goes through the retry policy, which only ever retries a
//     mutation that carries a key.
import type { TokenStore } from './auth/session.js';
import {
  buildPath,
  buildQuery,
  type AnyEndpoint,
  type EndpointInput,
  type EndpointOutput,
} from './contracts.js';
import { assertIdempotencyKey, createIdempotencyKey } from './idempotency.js';
import { IDEMPOTENCY_HEADER, ProblemError, type ResponseMeta } from './problems.js';
import {
  DEFAULT_RETRY_POLICY,
  isRetryable,
  retryDelayMs,
  sleep as realSleep,
  type RetryPolicy,
} from './retry.js';
import { createTransport, type Transport, type TransportOptions } from './transport.js';

const READ_METHODS = new Set(['get', 'head']);

/**
 * The 401 this client raises without asking the server, for a call it holds no token for. Shaped
 * like the backend's own so a caller cannot tell the two apart: same status, same code, and
 * `synthetic`, which is what "this client invented it" has always meant.
 */
const unauthenticated = (): ProblemError =>
  new ProblemError(
    {
      type: 'about:blank',
      title: 'Not signed in',
      status: 401,
      code: 'UNAUTHENTICATED',
      detail: 'This call needs a session and the client holds no token',
    },
    { status: 401, requestId: undefined, replayed: false, retryAfterMs: undefined, rateLimit: undefined },
    true,
  );

export interface ApiClientOptions extends Omit<TransportOptions, 'baseUrl'> {
  baseUrl: string;
  tokens?: TokenStore;
  retry?: Partial<RetryPolicy>;
  /** Injected so a test can assert the backoff without waiting for it. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onResponse?: (meta: ResponseMeta) => void;
}

export interface CallOptions {
  /**
   * Supply this when the attempt continues an earlier user action: a "try again" tap, or a replay
   * from the durable queue. Omit it and one is minted per call for a retryable endpoint.
   */
  idempotencyKey?: string;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface CallResult<T> {
  data: T;
  meta: ResponseMeta;
  /** The key this call used, so a caller can persist it and continue the action later. */
  idempotencyKey: string | undefined;
}

export interface ApiClient {
  call: <E extends AnyEndpoint>(
    endpoint: E,
    input: EndpointInput<E>,
    options?: CallOptions,
  ) => Promise<EndpointOutput<E>>;
  callWithMeta: <E extends AnyEndpoint>(
    endpoint: E,
    input: EndpointInput<E>,
    options?: CallOptions,
  ) => Promise<CallResult<EndpointOutput<E>>>;
  transport: Transport;
  tokens: TokenStore | undefined;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const { tokens, retry, sleep = realSleep, onResponse, ...transportOptions } = options;
  const transport = createTransport(transportOptions);
  const policy: RetryPolicy = { ...DEFAULT_RETRY_POLICY, ...retry };

  const callWithMeta = async <E extends AnyEndpoint>(
    endpoint: E,
    input: EndpointInput<E>,
    callOptions: CallOptions = {},
  ): Promise<CallResult<EndpointOutput<E>>> => {
    const typed: AnyEndpoint = endpoint;
    const path = `${buildPath(typed.path, input.params as Record<string, string | number> | undefined)}${buildQuery(input.query)}`;

    // Minted once, here, and reused by every attempt below. This is the whole idempotency story.
    const idempotencyKey = typed.retryable
      ? callOptions.idempotencyKey === undefined
        ? createIdempotencyKey()
        : assertIdempotencyKey(callOptions.idempotencyKey)
      : undefined;
    const idempotent = READ_METHODS.has(typed.method) || idempotencyKey !== undefined;

    // Serialised once, before the first attempt. The server hashes method, path, query and body, so
    // a caller object mutated during a backoff would otherwise turn a retry into a 422.
    const serialisedBody = input.body === undefined ? undefined : JSON.stringify(input.body);

    let refreshed = false;
    let attempt = 0;

    for (;;) {
      let snapshot = tokens?.read();

      // Nothing in hand for a call that needs a session. The token lives in memory only, so this is
      // every app's first paint: the refresh cookie is httpOnly and scoped to the auth route, and
      // no page can read it. Sending anyway bought a 401 that was certain before it was made — a
      // wasted round trip on every screen, and a console full of red the next person to look at it
      // has to rule out. One refresh first, single-flight, and the screen's whole first batch goes
      // out authenticated.
      if (tokens !== undefined && snapshot !== undefined && snapshot.accessToken === null) {
        if (typed.scope !== 'PUBLIC' && !refreshed) {
          refreshed = true;
          snapshot = await tokens.refreshOnce(snapshot.generation).catch(() => snapshot);
        }
        // Still nothing: the session is over, or the refresh route could not be reached. Either way
        // this request cannot succeed, so it is not sent. The caller branches on UNAUTHENTICATED
        // exactly as it would have on the server's own answer; `refreshOnce` has already told the
        // app if the session ended, and a refresh that merely failed signs nobody out.
        if (typed.scope !== 'PUBLIC' && !snapshot?.accessToken) throw unauthenticated();
      }

      const headers: Record<string, string> = { ...callOptions.headers };
      if (snapshot?.accessToken) headers.Authorization = `Bearer ${snapshot.accessToken}`;
      if (idempotencyKey !== undefined) headers[IDEMPOTENCY_HEADER] = idempotencyKey;

      try {
        const result = await transport.send<EndpointOutput<E>>({
          method: typed.method,
          path,
          headers,
          ...(serialisedBody !== undefined ? { serialisedBody } : {}),
          ...(callOptions.signal ? { signal: callOptions.signal } : {}),
          ...(typed.schema.response ? { responseSchema: typed.schema.response } : {}),
        });
        onResponse?.(result.meta);
        return { data: result.data, meta: result.meta, idempotencyKey };
      } catch (error) {
        if (error instanceof ProblemError) onResponse?.(responseMetaOf(error));

        // One refresh-and-retry per call. The refresh does not spend a policy attempt: a token
        // expiring mid-session is normal, not a failure worth burning the budget on.
        if (
          error instanceof ProblemError &&
          error.status === 401 &&
          tokens !== undefined &&
          snapshot !== undefined &&
          !refreshed
        ) {
          refreshed = true;
          // A refresh that cannot run — the route handler is down, the phone is offline — must not
          // replace the 401 the caller is branching on. The session is only over when the refresh
          // says so, which is `null`, and that is what fires `onSessionEnded`.
          const next = await tokens.refreshOnce(snapshot.generation).catch(() => undefined);
          if (next && next.accessToken !== null) continue;
        }

        attempt += 1;
        if (attempt >= policy.maxAttempts || !isRetryable(error, idempotent)) throw error;
        const delay = retryDelayMs(attempt - 1, error, policy);
        // The server asked for longer than this client is willing to wait: hand the caller the 429,
        // which carries `retryAfterMs` so the UI can say when to try again.
        if (delay === null) throw error;
        await sleep(delay, callOptions.signal);
      }
    }
  };

  const call = async <E extends AnyEndpoint>(
    endpoint: E,
    input: EndpointInput<E>,
    callOptions?: CallOptions,
  ): Promise<EndpointOutput<E>> => (await callWithMeta(endpoint, input, callOptions)).data;

  return { call, callWithMeta, transport, tokens };
}

const responseMetaOf = (error: ProblemError): ResponseMeta => ({
  status: error.status,
  requestId: error.requestId,
  replayed: error.replayed,
  retryAfterMs: error.retryAfterMs,
  rateLimit: error.rateLimit,
});
