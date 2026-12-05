// The record a run leaves behind: `docs/staging-check/<feature>/result.md`, overwritten every run.
//
// It is committed, because "F-016 passed on staging on this commit" is the evidence FEATURE_MAP.md's
// Done depends on, and it has to survive the run that produced it. The screenshots beside it are not
// committed — they are regenerated, they are large, and the markdown already says what they show.
//
// Nothing secret reaches this file, and one thing in it is SEMI-secret: since 2026-12-05 a persona's
// address is a public Mailinator inbox whose unguessable name is the only thing keeping its mail
// private. The handle and the address of the walk's cast are published here as they always were —
// they are already committed in `personas.ts`, so a record adds no exposure — but `describeStep`
// deliberately prints an inbox step's PERSONA and never its address. The password is never read by
// this module.

export interface RecordInput {
  feature: string;
  title: string;
  /** What a pass means, from the walk. */
  proves: string;
  /**
   * Which stack this ran against. Absent means `staging`, which is what every record written before
   * the local environment existed meant.
   *
   * It is rendered as a whole paragraph rather than a word, because the difference between the two
   * claims is the single most important thing about a local record and the one a reader skimming for
   * a PASS will otherwise miss.
   */
  environment?: 'staging' | 'local';
  target: { id: string; app: string; api: string };
  persona: { id: string; username: string; email: string } | null;
  /**
   * The other personas the walk signed in, each with the app it was signed in to.
   *
   * A two-party walk's record has to say who the second party was and where: "the buyer was
   * refused" means nothing unless the reader can see which account and which deployment.
   */
  cast?: readonly { id: string; username: string; email: string; app: string }[];
  /** ISO 8601, UTC. */
  ranAt: string;
  /** The staging commit the apps were serving, when the harness could learn it. */
  commit?: string;
  pass: boolean;
  steps: readonly {
    index: number;
    description: string;
    ok: boolean;
    detail?: string;
    actor?: string;
    cleanup?: boolean;
  }[];
  shots: readonly string[];
  sideEffects: readonly string[];
  /** Set when the run never got as far as the walk (sign-in failed, host refused). */
  abortedBy?: string;
  /**
   * What the money guard saw, when the run asked the deployment for a checkout.
   *
   * Recorded on every run that minted one, pass or fail, because "which Paystack mode was this
   * deployment in when the walk paid" is the one fact nobody can reconstruct afterwards: the key is
   * issued per attempt and the record is the only place it is ever stated. The MODE, never the key.
   */
  funding?: { seen: boolean; mode: string; refusal?: string; declined?: string };
  /** What the walk found that a pass does not say. See `Walk.findings`. */
  findings?: readonly string[];
}

/** What to call the thing that answered: a local run has no deployment to blame or credit. */
const where = (input: RecordInput): string =>
  input.environment === 'local' ? 'local backend' : 'deployment';

const tick = (step: { ok: boolean; skipped?: boolean }): string =>
  step.skipped === true ? 'skip' : step.ok ? 'pass' : 'FAIL';

export function renderRecord(input: RecordInput): string {
  const failed = input.steps.find((step) => !step.ok);
  const lines: string[] = [
    `# ${input.feature} — ${input.title}`,
    '',
    `- **Result:** ${input.pass ? '**PASS**' : '**FAIL**'}`,
    `- **Ran:** ${input.ranAt}`,
    `- **App:** ${input.target.app} (target \`${input.target.id}\`) against ${input.target.api}`,
    `- **Persona:** ${input.persona === null ? 'signed out' : `${input.persona.id} — @${input.persona.username}, ${input.persona.email}`}`,
  ];
  for (const member of input.cast ?? []) {
    lines.push(`- **Also signed in:** ${member.id} — @${member.username}, ${member.email}, on ${member.app}`);
  }
  if (input.commit !== undefined) {
    lines.push(`- **${input.environment === 'local' ? 'Commit' : 'Staging commit'}:** \`${input.commit}\``);
  }
  // No trailing space when the list follows: `prettier --check` fails on one, and a record that is
  // born unformatted has to be reformatted by hand after every single run.
  lines.push(
    input.sideEffects.length === 0
      ? '- **Side effects:** none — this walk only reads'
      : '- **Side effects:**',
  );
  for (const effect of input.sideEffects) lines.push(`  - ${effect}`);
  if (input.environment === 'local') {
    lines.push(
      '',
      '## This ran on a local stack, not on a deployment',
      '',
      'Every process in this run was on one laptop: the API and the BullMQ worker from this worktree, the Next',
      'dev servers, and the Docker Postgres and Redis of `pnpm infra:up`. The accounts it signed in as were',
      'created by `tools/staging-check/scripts/seed-local.mjs` in that local database, and the KYC provider is',
      'the deterministic `FAKE` adapter that development defaults to (`TRUST_KYC_PROVIDER`), not a real one.',
      '',
      '**What that proves:** the platform\u2019s own code — this commit\u2019s backend, this commit\u2019s screens, the real',
      'migrations, the real jobs and the real money guard — carries a real user through this flow end to end, and',
      'every gate on the way was satisfied rather than removed.',
      '',
      '**What it does not prove:** that the DEPLOYED apps do, on the deployed database, against the deployed',
      'providers. A staging record under `docs/staging-check/` is the only thing that says that, and this file is',
      'deliberately not one. Anything that depends on a real provider (a real NIN against the national record, a',
      'real liveness camera, a real courier) is out of this run\u2019s reach by construction.',
    );
  }
  lines.push('', '## What a pass means', '', input.proves, '', '## Steps', '');
  let cleanupHeaded = false;
  for (const step of input.steps) {
    // The undo is listed apart from the walk. A reader at 2am wants to know whether staging was
    // handed back clean without having to work out which of thirty steps were the putting-back.
    if (step.cleanup === true && !cleanupHeaded) {
      cleanupHeaded = true;
      lines.push(
        '',
        '## Putting staging back',
        '',
        'These ran after the walk, pass or fail. A failure here means staging is still holding what the walk did.',
        '',
      );
    }
    const who = step.actor === undefined ? '' : ` _(${step.actor})_`;
    lines.push(
      `${String(step.index)}. ${tick(step)} — ${step.description}${who}${step.detail === undefined ? '' : `\n   - ${step.detail}`}`,
    );
  }
  if (input.abortedBy !== undefined) {
    lines.push('', '## Aborted', '', input.abortedBy);
  }
  if (input.funding !== undefined) {
    lines.push('', '## Money', '');
    if (input.funding.seen) {
      lines.push(
        `The ${where(input)} issued a checkout, and its Paystack public key is a **${input.funding.mode}**-mode key.`,
      );
    } else if (input.funding.declined !== undefined) {
      lines.push(
        `The ${where(input)} was asked for a checkout and **refused to issue one**, so no payment key exists ` +
          'for this run and nothing could be paid. It answered:',
        '',
        `> ${input.funding.declined}`,
      );
    } else {
      lines.push(
        `The ${where(input)} was never asked for a checkout, so no payment key was issued and nothing could be paid.`,
      );
    }
    if (input.funding.refusal !== undefined) lines.push('', `**Refused:** ${input.funding.refusal}`);
  }
  // Pass or fail: a feature can work and still be wrong next to where it works, and that is exactly
  // what a person walking the real deployment notices and a unit test never will.
  if ((input.findings ?? []).length > 0) {
    lines.push('', '## What this run found', '');
    for (const finding of input.findings ?? []) lines.push(`- ${finding}`);
  }
  if (failed !== undefined) {
    lines.push(
      '',
      '## What a user sees',
      '',
      `Step ${String(failed.index)} — ${failed.description} — did not happen: ${failed.detail ?? 'no detail'}.`,
      '',
      '<!-- Say here, in a user’s words, what is wrong on the screen. A failing staging check is a finding',
      '     about the product, not about the harness, until the harness is proven to be the cause. -->',
    );
  }
  lines.push('', '## Screenshots', '');
  if (input.shots.length === 0) lines.push('None: the walk failed before its first screenshot.');
  for (const shot of input.shots) lines.push(`- \`${shot}\` (not committed; re-run to regenerate)`);
  lines.push('');
  return lines.join('\n');
}

/** One line for a console, and for the manager's run log. */
export function renderSummary(input: RecordInput): string {
  const failed = input.steps.filter((step) => !step.ok).length;
  return `${input.feature} ${input.pass ? 'PASS' : 'FAIL'} — ${String(input.steps.length - failed)}/${String(input.steps.length)} steps on ${input.target.app}`;
}
