// Which deployment this harness is allowed to touch, and the refusal that keeps it off production.
//
// A staging check logs in, clicks, and on some walks writes. Pointed at komtru.com that is a stranger's
// money and a stranger's inbox, so the allowlist is in code and the refusal is a thrown error rather
// than a sentence in a runbook. Everything not named here is refused, including a host that merely
// looks like staging: an allowlist cannot be defeated by a new production hostname nobody told it about.
//
// There are two allowlists, not one, and they never merge. `staging` is the deployed apps; `local` is
// this laptop's own stack against its own Postgres (docs/local-check). Adding localhost did not widen
// the staging list by a single host — `environmentOf` picks ONE of the two, and a host that is not in
// the chosen one is refused by the same thrown error it always was. The production refusal runs FIRST
// and in BOTH environments, so `--env local --app https://app.komtru.com` is refused by name rather
// than falling through to "not a known local host": the operator who typed that needs to be told what
// they nearly did, not corrected on a hostname.

/** Which allowlist a run is bound to. Never inferred from a URL — a run states it, once. */
export type Environment = 'staging' | 'local';

export const ENVIRONMENTS: readonly Environment[] = Object.freeze(['staging', 'local']);

/** A deployment the harness may drive. One row per app, because a walk names the app it walks. */
export interface Target {
  /** What `--target` takes. */
  id: string;
  /** The app a walk opens, origin only. */
  app: string;
  /** The backend that app talks to. Recorded in the result, never called directly by a walk. */
  api: string;
  label: string;
}

/**
 * The staging deployments, from `docs/runbooks/deploy-backend.md` and the Vercel projects.
 *
 * `logistics` was verified reachable on 2026-12-03: `https://staging-logistics.komtru.com/` answers
 * 307 to its own `/sign-in`, so the DNS move the runbook left open has happened.
 */
export const TARGETS: readonly Target[] = Object.freeze([
  {
    id: 'app',
    app: 'https://staging.komtru.com',
    api: 'https://staging-api.komtru.com',
    label: 'Consumer app (web-app-ui), staging',
  },
  {
    id: 'ops',
    app: 'https://staging-ops.komtru.com',
    api: 'https://staging-api.komtru.com',
    label: 'TrustOps console (operations-app), staging',
  },
  {
    id: 'logistics',
    app: 'https://staging-logistics.komtru.com',
    api: 'https://staging-api.komtru.com',
    label: 'Logistics partner portal (logistics-ops), staging',
  },
]);

/**
 * This laptop's own stack: the ports in README.md's dev-server table, against the local Postgres.
 *
 * A local run is a DIFFERENT CLAIM from a staging run and is kept apart everywhere — its records go
 * to `docs/local-check/`, not `docs/staging-check/` — but it is the same harness, the same walk DSL
 * and the same money guard. The API is here for the record only, exactly as it is for staging.
 *
 * `logistics` HAS a row since F-065's local check: `apps/logistics-ops` builds and serves on 3003
 * like every other app, and the note that used to stand here — that there was nothing on this
 * machine to drive — was only ever true of `next dev`, which the EMFILE ceiling made unusable as a
 * fourth server. `next build` + `next start` watches no files (docs/runbooks/local-check.md).
 */
export const LOCAL_TARGETS: readonly Target[] = Object.freeze([
  {
    id: 'app',
    app: 'http://localhost:3001',
    api: 'http://localhost:7813',
    label: 'Consumer app (web-app-ui), local',
  },
  {
    id: 'ops',
    app: 'http://localhost:3002',
    api: 'http://localhost:7813',
    label: 'TrustOps console (operations-app), local',
  },
  {
    id: 'park',
    app: 'http://localhost:3004',
    api: 'http://localhost:7813',
    label: 'Park Agent custody app (park-agent-app), local',
  },
  {
    id: 'logistics',
    app: 'http://localhost:3003',
    api: 'http://localhost:7813',
    label: 'Logistics partner portal (logistics-ops), local',
  },
]);

export const TARGET_IDS: readonly string[] = TARGETS.map((target) => target.id);
export const LOCAL_TARGET_IDS: readonly string[] = LOCAL_TARGETS.map((target) => target.id);

/** The allowlist for an environment. One of two tables, never their union. */
export const targetsFor = (env: Environment): readonly Target[] =>
  env === 'local' ? LOCAL_TARGETS : TARGETS;

/**
 * Hosts this harness must never drive, named so the refusal can say which one it is.
 *
 * The allowlist above already excludes them. This list exists so the message is "that is production"
 * rather than "unknown target", because the two mistakes need different answers from the operator.
 */
export const PRODUCTION_HOSTS: readonly string[] = Object.freeze([
  'komtru.com',
  'www.komtru.com',
  'app.komtru.com',
  'api.komtru.com',
  'ops.komtru.com',
  'logistics.komtru.com',
  'passport.komtru.com',
  'park.komtru.com',
]);

const ALLOWED_HOSTS = new Set(TARGETS.flatMap((target) => [hostOf(target.app), hostOf(target.api)]));
/**
 * Extra loopback ports a local run may be pointed at with `--app`.
 *
 * This laptop runs several worktrees at once, and the first one to start takes 3001–3005 — so the
 * app answering on 3001 is often a DIFFERENT CHECKOUT on a different branch. A walk that must prove
 * the code in this worktree therefore serves it on a port of its own and overrides the origin,
 * because that is the only way its record can honestly name the commit it ran at. (F-016's run hit
 * exactly this and edited the table by hand; this is that edit, made once and explained.)
 *
 * It widens nothing: `LOOPBACK_HOSTNAMES` below still has to pass, so these are this machine or
 * nothing, and the staging allowlist is untouched.
 */
const LOCAL_ALTERNATE_PORTS: readonly number[] = Object.freeze([3011, 3012, 3013, 3014, 3015]);

const LOCAL_HOSTS = new Set([
  ...LOCAL_TARGETS.flatMap((target) => [hostOf(target.app), hostOf(target.api)]),
  ...LOCAL_ALTERNATE_PORTS.flatMap((port) => [`localhost:${String(port)}`, `127.0.0.1:${String(port)}`]),
]);

const allowedHostsFor = (env: Environment): ReadonlySet<string> =>
  env === 'local' ? LOCAL_HOSTS : ALLOWED_HOSTS;

/**
 * The hostnames a `local` URL may carry, whatever port is on it.
 *
 * Belt and braces over the port allowlist above, and the brace that matters: a second check on the
 * HOSTNAME is what makes it impossible for a future row in `LOCAL_TARGETS` to quietly point the
 * "local" environment at something on the network. A local run drives this machine or nothing.
 */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function hostOf(url: string): string {
  return new URL(url).host.toLowerCase();
}

export class UnsafeTarget extends Error {}

/**
 * The guard every entry point runs before a browser exists.
 *
 * Takes a URL rather than a target id, so a `--app` override, a redirect followed mid-walk and a link
 * a page offers all go through the same check.
 *
 * On `staging`, HTTPS is required: a staging session cookie sent in clear is a real credential on a
 * real deployment. On `local` it is not, and that is not a relaxation of the staging rule — it is a
 * different rule for a different fact. `next dev` serves http on loopback, the bytes never leave the
 * machine, and the session belongs to a user this laptop's own seeder created. Requiring https there
 * would mean no local run at all, which is the outcome this environment exists to avoid.
 */
export function assertSafeUrl(raw: string, env: Environment = 'staging'): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeTarget(
      `${raw} is not a URL. Pass an origin such as ${env === 'local' ? 'http://localhost:3001' : 'https://staging.komtru.com'}.`,
    );
  }
  const host = url.host.toLowerCase();
  const allowed = allowedHostsFor(env);
  // FIRST, and in both environments. `--env local https://app.komtru.com` must be told it aimed at
  // production, not merely that localhost was expected.
  if (PRODUCTION_HOSTS.includes(host)) {
    throw new UnsafeTarget(
      `Refusing to run against ${host}: that is production. This harness logs in as a persona and can write. ` +
        `Allowed: ${[...allowed].join(', ')}.`,
    );
  }
  if (!allowed.has(host)) {
    throw new UnsafeTarget(
      `Refusing to run against ${host}: it is not a known ${env} host. ` +
        `Add it to ${env === 'local' ? 'LOCAL_TARGETS' : 'TARGETS'} in tools/staging-check/src/targets.ts if it is one. ` +
        `Allowed: ${[...allowed].join(', ')}.`,
    );
  }
  if (env === 'local') {
    if (!LOOPBACK_HOSTNAMES.has(url.hostname.toLowerCase())) {
      throw new UnsafeTarget(
        `Refusing ${raw}: a local run drives this machine, so its host must be loopback.`,
      );
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new UnsafeTarget(`Refusing ${raw}: a walk opens http or https, not ${url.protocol}.`);
    }
    return url;
  }
  if (url.protocol !== 'https:') {
    throw new UnsafeTarget(
      `Refusing ${raw}: a staging check runs over https, so the session is not in clear.`,
    );
  }
  return url;
}

/** The staging guard, unchanged, and the name every existing caller already uses. */
export const assertStagingUrl = (raw: string): URL => assertSafeUrl(raw, 'staging');

/** The named deployment in the named environment, guarded. */
export function targetFor(id: string, env: Environment = 'staging'): Target {
  const table = targetsFor(env);
  const target = table.find((candidate) => candidate.id === id);
  if (!target) {
    throw new UnsafeTarget(
      `No target "${id}"${env === 'local' ? ' on the local stack' : ''}. ` +
        `Known targets: ${table.map((row) => row.id).join(', ')}.`,
    );
  }
  assertSafeUrl(target.app, env);
  assertSafeUrl(target.api, env);
  return target;
}
