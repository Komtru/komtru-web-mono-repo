// The record a run leaves behind: `docs/staging-check/<feature>/result.md`, overwritten every run.
//
// It is committed, because "F-016 passed on staging on this commit" is the evidence FEATURE_MAP.md's
// Done depends on, and it has to survive the run that produced it. The screenshots beside it are not
// committed — they are regenerated, they are large, and the markdown already says what they show.
//
// Nothing secret reaches this file. A persona's handle and its `komtru.invalid` address are published
// here deliberately; the password is never read by this module.

export interface RecordInput {
  feature: string;
  title: string;
  /** What a pass means, from the walk. */
  proves: string;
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
  if (input.commit !== undefined) lines.push(`- **Staging commit:** \`${input.commit}\``);
  lines.push(`- **Side effects:** ${input.sideEffects.length === 0 ? 'none — this walk only reads' : ''}`);
  for (const effect of input.sideEffects) lines.push(`  - ${effect}`);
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
        `The deployment issued a checkout, and its Paystack public key is a **${input.funding.mode}**-mode key.`,
      );
    } else if (input.funding.declined !== undefined) {
      lines.push(
        'The deployment was asked for a checkout and **refused to issue one**, so no payment key exists for ' +
          'this run and nothing could be paid. It answered:',
        '',
        `> ${input.funding.declined}`,
      );
    } else {
      lines.push(
        'The deployment was never asked for a checkout, so no payment key was issued and nothing could be paid.',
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
