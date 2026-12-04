// What an agent's tap becomes. Every custody write goes through `@komtru/api-client`'s durable retry queue
// with one Idempotency-Key minted at the tap, and this is the layer that tells the screen what happened to it,
// honestly:
//
//   queued     in the queue, not delivered: no line, or waiting its turn. The server knows nothing yet.
//   retrying   an attempt failed in a way a repeat can fix; it is still queued and still unknown to the server.
//   confirmed  the server answered 2xx. Only now is the thing done.
//   rejected   the server refused it and the queue gave up: it did NOT happen, and the screen must say so.
//
// A screen never draws a confirmed tick for anything that is not `confirmed`. The store is injected so tests use
// memory and the browser uses IndexedDB (a queued release survives the phone locking).
import {
  PARK_QUEUE_ENDPOINTS,
  ProblemError,
  createRetryQueue,
  queueRetryDelayMs,
  type ApiClient,
  type ParkQueueEndpointName,
  type QueueEvent,
  type QueueStore,
  type QueuedRequest,
} from '@komtru/api-client';

export type ActionStatus = 'queued' | 'retrying' | 'confirmed' | 'rejected';

export interface ActionFailure {
  title: string;
  detail: string | undefined;
  status: number | undefined;
  code: string | undefined;
  /** A wrong PIN's `attemptsRemaining`, which the server sends as a problem extension member. */
  attemptsRemaining: number | undefined;
}

export interface ActionState {
  /** The queue entry's id: what a screen holds on to. */
  id: string;
  endpoint: ParkQueueEndpointName;
  idempotencyKey: string;
  status: ActionStatus;
  attempts: number;
  /** The server's answer, once `confirmed`. */
  result?: unknown;
  /** Why it did not go, once `rejected`; the last failed attempt's, while `retrying`. */
  failure?: ActionFailure;
}

export interface ActionSnapshot {
  actions: Readonly<Record<string, ActionState>>;
  /** Queued or retrying: what the queue indicator counts. */
  pending: number;
}

export interface ActionCenter {
  submit: (endpoint: ParkQueueEndpointName, input: unknown) => Promise<ActionState>;
  /** Loads what an earlier visit left queued, so the indicator is honest after a reload. */
  restore: () => Promise<void>;
  flush: () => Promise<void>;
  /** Forgets everything queued and tracked: for sign-out, so one agent's unsent work never goes out as the next one's. */
  clear: () => Promise<void>;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ActionSnapshot;
  close: () => Promise<void>;
}

export interface ActionCenterOptions {
  client: ApiClient;
  store: QueueStore;
  /** `navigator.onLine`. False holds the queue without spending an attempt. */
  isOnline?: () => boolean;
  /** Injected so a test controls the backoff. */
  setTimer?: (run: () => void, ms: number) => () => void;
}

export function describeFailure(error: unknown): ActionFailure {
  if (error instanceof ProblemError) {
    const remaining: unknown = error.problem['attemptsRemaining'];
    return {
      title: error.problem.title,
      detail: error.problem.detail,
      status: error.status,
      code: error.code,
      attemptsRemaining: typeof remaining === 'number' ? remaining : undefined,
    };
  }
  return {
    title: error instanceof Error ? error.message : 'It did not reach Komtru',
    detail: undefined,
    status: undefined,
    code: undefined,
    attemptsRemaining: undefined,
  };
}

/**
 * Refusals that will answer the same way however often the phone asks.
 *
 * The queue stops at the head rather than skipping it — order is the guarantee for a custody trail —
 * so an entry that can never succeed is not just a wasted ten attempts: it is every arrival and
 * inspection behind it, stuck, while an agent watches a spinner at a counter. These two are final:
 *
 *  - `PARK_PIN_LOCKED` — three wrong attempts, and only TrustOps clearing the case can change it;
 *  - `INVALID_TRANSITION` — the parcel is not at that step. A true duplicate of this very request is
 *    replayed from the idempotency record and never reaches the state machine, so this is always a
 *    real "no", not a retry of something that already worked.
 *
 * Deliberately NOT `CONFLICT`: that is the code the idempotency gate itself answers while a first
 * attempt is still in flight, which is exactly the case a retry is for.
 */
export const PARK_TERMINAL_CODES: readonly string[] = ['PARK_PIN_LOCKED', 'INVALID_TRANSITION'];

export const isTerminalRefusal = (error: unknown): boolean =>
  error instanceof ProblemError && error.code !== undefined && PARK_TERMINAL_CODES.includes(error.code);

const defaultTimer = (run: () => void, ms: number): (() => void) => {
  const handle = setTimeout(run, ms);
  return () => {
    clearTimeout(handle);
  };
};

export function createActionCenter({
  client,
  store,
  isOnline = () => true,
  setTimer = defaultTimer,
}: ActionCenterOptions): ActionCenter {
  let actions: Record<string, ActionState> = {};
  let snapshot: ActionSnapshot = { actions, pending: 0 };
  const listeners = new Set<() => void>();
  let cancelRetry: (() => void) | undefined;

  const publish = (next: Record<string, ActionState>): void => {
    actions = next;
    snapshot = {
      actions,
      pending: Object.values(actions).filter((a) => a.status === 'queued' || a.status === 'retrying').length,
    };
    for (const listener of listeners) listener();
  };
  const put = (state: ActionState): void => {
    publish({ ...actions, [state.id]: state });
  };
  const stateOf = (entry: QueuedRequest): ActionState => ({
    id: entry.id,
    endpoint: entry.endpoint as ParkQueueEndpointName,
    idempotencyKey: entry.idempotencyKey,
    status: 'queued',
    attempts: entry.attempts,
  });

  const queue = createRetryQueue({
    client,
    endpoints: PARK_QUEUE_ENDPOINTS,
    store,
    isTerminal: isTerminalRefusal,
    onEvent: (event: QueueEvent) => {
      switch (event.type) {
        case 'enqueued':
          put(stateOf(event.entry));
          break;
        case 'sent':
          put({ ...stateOf(event.entry), status: 'confirmed', result: event.data });
          break;
        case 'retrying': {
          put({
            ...stateOf(event.entry),
            status: 'retrying',
            attempts: event.entry.attempts,
            failure: describeFailure(event.error),
          });
          cancelRetry?.();
          cancelRetry = setTimer(
            () => {
              void flush();
            },
            queueRetryDelayMs(event.entry, event.error),
          );
          break;
        }
        case 'dropped':
          put({
            ...stateOf(event.entry),
            status: 'rejected',
            failure: describeFailure(event.error),
          });
          break;
        case 'idle':
          break;
      }
    },
  });

  const flush = async (): Promise<void> => {
    if (!isOnline()) return;
    await queue.flush();
  };

  return {
    submit: async (endpoint, input) => {
      const entry = await queue.enqueue(endpoint, input);
      void flush();
      return actions[entry.id] ?? stateOf(entry);
    },
    restore: async () => {
      const waiting = await queue.pending();
      const next = { ...actions };
      for (const entry of waiting) next[entry.id] ??= stateOf(entry);
      publish(next);
      void flush();
    },
    flush,
    clear: async () => {
      cancelRetry?.();
      await queue.clear();
      publish({});
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    close: async () => {
      cancelRetry?.();
      await queue.close();
    },
  };
}
