// Which deployment this harness is allowed to touch, and the refusal that keeps it off production.
//
// A staging check logs in, clicks, and on some walks writes. Pointed at komtru.com that is a stranger's
// money and a stranger's inbox, so the allowlist is in code and the refusal is a thrown error rather
// than a sentence in a runbook. Everything not named here is refused, including a host that merely
// looks like staging: an allowlist cannot be defeated by a new production hostname nobody told it about.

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

export const TARGET_IDS: readonly string[] = TARGETS.map((target) => target.id);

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

function hostOf(url: string): string {
  return new URL(url).host.toLowerCase();
}

export class UnsafeTarget extends Error {}

/**
 * The guard every entry point runs before a browser exists.
 *
 * Takes a URL rather than a target id, so a `--app` override, a redirect followed mid-walk and a link
 * a page offers all go through the same check. HTTPS is required: a staging session cookie sent in
 * clear is a real credential on a real deployment.
 */
export function assertStagingUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeTarget(`${raw} is not a URL. Pass an origin such as https://staging.komtru.com.`);
  }
  const host = url.host.toLowerCase();
  if (PRODUCTION_HOSTS.includes(host)) {
    throw new UnsafeTarget(
      `Refusing to run against ${host}: that is production. This harness logs in as a persona and can write. ` +
        `Allowed: ${[...ALLOWED_HOSTS].join(', ')}.`,
    );
  }
  if (!ALLOWED_HOSTS.has(host)) {
    throw new UnsafeTarget(
      `Refusing to run against ${host}: it is not a known staging host. ` +
        `Add it to TARGETS in tools/staging-check/src/targets.ts if it is one. ` +
        `Allowed: ${[...ALLOWED_HOSTS].join(', ')}.`,
    );
  }
  if (url.protocol !== 'https:') {
    throw new UnsafeTarget(
      `Refusing ${raw}: a staging check runs over https, so the session is not in clear.`,
    );
  }
  return url;
}

/** The named deployment, guarded. */
export function targetFor(id: string): Target {
  const target = TARGETS.find((candidate) => candidate.id === id);
  if (!target) {
    throw new UnsafeTarget(`No target "${id}". Known targets: ${TARGET_IDS.join(', ')}.`);
  }
  assertStagingUrl(target.app);
  assertStagingUrl(target.api);
  return target;
}
