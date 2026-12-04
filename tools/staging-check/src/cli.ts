// `pnpm staging-check --feature F-016`
//
// Drives the deployed staging app as a real persona, asserts what a user would see, and writes
// docs/staging-check/<feature>/result.md. Staging only: see tools/staging-check/src/targets.ts.
import { parseArgs } from 'node:util';

import { PERSONAS, STAGING_PERSONAS } from './personas.ts';
import { recordDirFor, stagingCheck } from './run.ts';
import { ENVIRONMENTS, LOCAL_TARGET_IDS, TARGET_IDS, type Environment } from './targets.ts';
import { featureIdsFor, walksFor, walkFor } from './walks.ts';

const USAGE = `Usage: pnpm staging-check --feature <F-0xx> [--env staging|local] [--app <origin>] [--out <dir>] [--commit <sha>] [--headed] [--video <dir>]
       pnpm staging-check --list [--env local]
       pnpm staging-check --personas-json

  --feature  A feature id with a walk in tools/staging-check/src/walks.ts: ${featureIdsFor('staging').join(', ')}.
  --env      Which stack to drive: ${ENVIRONMENTS.join(' or ')}. Default staging.
             local is this laptop (${LOCAL_TARGET_IDS.join(', ')}) against the local database; its records go to
             ${recordDirFor('local')}/, never ${recordDirFor('staging')}/, because it is a different claim.
  --app      Override the app origin. Must be a host of the chosen environment (staging: ${TARGET_IDS.join(', ')}).
  --out      Where the record and the screenshots go. Default: ${recordDirFor('staging')} (local: ${recordDirFor('local')}).
  --commit   The commit under check, recorded in the result.
  --headed   Watch it happen in a real window.
  --video    Record each browser context to this directory. Keep it git-ignored; videos are never committed.
  --list     Print the walks, their personas and their side effects, and run nothing.
  --personas-json  Print the STAGING persona registry as JSON, which is what the provisioner on the staging host
             reads. Local-only personas are excluded: they must never be created on a deployment.

Before the first run, export KOMTRU_STAGING_CHECK_PASSWORD (from the git-ignored docs/specs/backend-apis.env)
and provision the personas — docs/runbooks/staging-check.md. For --env local, run
tools/staging-check/scripts/seed-local.mjs instead (docs/runbooks/local-check.md).`;

function fail(message: string): never {
  process.stderr.write(`${message}\n\n${USAGE}\n`);
  process.exit(2);
}

const { values } = (() => {
  try {
    return parseArgs({
      options: {
        feature: { type: 'string' },
        env: { type: 'string' },
        video: { type: 'string' },
        app: { type: 'string' },
        out: { type: 'string' },
        commit: { type: 'string' },
        headed: { type: 'boolean' },
        list: { type: 'boolean' },
        'personas-json': { type: 'boolean' },
      },
      strict: true,
    });
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
})();

const env: Environment = (() => {
  const wanted = values.env ?? 'staging';
  if (wanted !== 'staging' && wanted !== 'local') {
    return fail(`--env takes ${ENVIRONMENTS.join(' or ')}, not "${wanted}".`);
  }
  return wanted;
})();

if (values['personas-json'] === true) {
  // The registry is the single source of truth for who exists on staging; the provisioner reads this.
  // Local-only personas are filtered out HERE rather than trusted to be filtered on the host: the
  // provisioner creates every row it is handed, and a fixture meant for a laptop must not become an
  // account on a deployment because somebody piped the wrong list.
  process.stdout.write(`${JSON.stringify(STAGING_PERSONAS, null, 2)}\n`);
  process.exit(0);
}

if (values.list === true) {
  const lines: string[] = [`Walks (${env}):`];
  for (const walk of Object.values(walksFor(env))) {
    lines.push(
      `  ${walk.feature}  ${walk.status === 'implemented' ? 'runnable ' : 'stub     '} ${walk.title}`,
      `          persona ${walk.persona ?? 'none'} on ${walk.target}; ` +
        `${walk.sideEffects.length === 0 ? 'reads only' : `${String(walk.sideEffects.length)} side effect(s)`}`,
    );
    if (walk.status === 'stub') lines.push(`          blocked by: ${walk.blockedBy ?? 'unstated'}`);
  }
  lines.push('', 'Personas:');
  for (const persona of PERSONAS) {
    const state =
      persona.localOnly === true ? 'local only' : persona.provisioned ? 'provisioned' : 'NOT provisioned';
    lines.push(`  ${persona.id.padEnd(13)} @${persona.username.padEnd(24)} ${persona.email}  ${state}`);
  }
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exit(0);
}

if (values.feature === undefined) fail('--feature is required.');

const walk = (() => {
  try {
    return walkFor(values.feature, env);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
})();

const result = await stagingCheck({
  walk,
  env,
  ...(values.video === undefined ? {} : { videoDir: values.video }),
  ...(values.app === undefined ? {} : { appOrigin: values.app }),
  ...(values.out === undefined ? {} : { outDir: values.out }),
  ...(values.commit === undefined ? {} : { commit: values.commit }),
  ...(values.headed === true ? { headed: true } : {}),
}).catch((error: unknown) => {
  // An operator problem — production refused, no secret, no persona — is a line, not a stack trace.
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`staging-check: ${message}\n`);
  if (process.env.KOMTRU_STAGING_CHECK_TRACE === '1') process.stderr.write(`${String(error)}\n`);
  else process.stderr.write('Set KOMTRU_STAGING_CHECK_TRACE=1 for the full trace.\n');
  process.exit(1);
});

process.stdout.write(`${result.summary}\n  record  ${result.recordPath}\n`);
process.exit(result.pass ? 0 : 1);
