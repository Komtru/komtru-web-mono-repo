// `pnpm staging-check --feature F-016`
//
// Drives the deployed staging app as a real persona, asserts what a user would see, and writes
// docs/staging-check/<feature>/result.md. Staging only: see tools/staging-check/src/targets.ts.
import { parseArgs } from 'node:util';

import { PERSONAS } from './personas.ts';
import { RECORD_DIR, stagingCheck } from './run.ts';
import { TARGET_IDS } from './targets.ts';
import { FEATURE_IDS, WALKS, walkFor } from './walks.ts';

const USAGE = `Usage: pnpm staging-check --feature <F-0xx> [--app <origin>] [--out <dir>] [--commit <sha>] [--headed]
       pnpm staging-check --list
       pnpm staging-check --personas-json

  --feature  A feature id with a walk in tools/staging-check/src/walks.ts: ${FEATURE_IDS.join(', ')}.
  --app      Override the app origin. Must be a staging host (${TARGET_IDS.join(', ')} are the known targets).
  --out      Where the record and the screenshots go. Default: ${RECORD_DIR}.
  --commit   The staging commit under check, recorded in the result.
  --headed   Watch it happen in a real window.
  --list     Print the walks, their personas and their side effects, and run nothing.
  --personas-json  Print the persona registry as JSON, which is what the provisioner on the staging host reads.

Before the first run, export KOMTRU_STAGING_CHECK_PASSWORD (from the git-ignored docs/specs/backend-apis.env)
and provision the personas — docs/runbooks/staging-check.md.`;

function fail(message: string): never {
  process.stderr.write(`${message}\n\n${USAGE}\n`);
  process.exit(2);
}

const { values } = (() => {
  try {
    return parseArgs({
      options: {
        feature: { type: 'string' },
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

if (values['personas-json'] === true) {
  // The registry is the single source of truth for who exists on staging; the provisioner reads this.
  process.stdout.write(`${JSON.stringify(PERSONAS, null, 2)}\n`);
  process.exit(0);
}

if (values.list === true) {
  const lines: string[] = ['Walks:'];
  for (const walk of Object.values(WALKS)) {
    lines.push(
      `  ${walk.feature}  ${walk.status === 'implemented' ? 'runnable ' : 'stub     '} ${walk.title}`,
      `          persona ${walk.persona ?? 'none'} on ${walk.target}; ` +
        `${walk.sideEffects.length === 0 ? 'reads only' : `${String(walk.sideEffects.length)} side effect(s)`}`,
    );
    if (walk.status === 'stub') lines.push(`          blocked by: ${walk.blockedBy ?? 'unstated'}`);
  }
  lines.push('', 'Personas:');
  for (const persona of PERSONAS) {
    lines.push(
      `  ${persona.id.padEnd(10)} @${persona.username.padEnd(22)} ${persona.email}  ` +
        `${persona.provisioned ? 'provisioned' : 'NOT provisioned'}`,
    );
  }
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exit(0);
}

if (values.feature === undefined) fail('--feature is required.');

const walk = (() => {
  try {
    return walkFor(values.feature);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
})();

const result = await stagingCheck({
  walk,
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
