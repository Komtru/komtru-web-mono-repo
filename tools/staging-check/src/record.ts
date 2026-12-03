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
  /** ISO 8601, UTC. */
  ranAt: string;
  /** The staging commit the apps were serving, when the harness could learn it. */
  commit?: string;
  pass: boolean;
  steps: readonly { index: number; description: string; ok: boolean; detail?: string }[];
  shots: readonly string[];
  sideEffects: readonly string[];
  /** Set when the run never got as far as the walk (sign-in failed, host refused). */
  abortedBy?: string;
}

const tick = (ok: boolean): string => (ok ? 'pass' : 'FAIL');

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
  if (input.commit !== undefined) lines.push(`- **Staging commit:** \`${input.commit}\``);
  lines.push(`- **Side effects:** ${input.sideEffects.length === 0 ? 'none — this walk only reads' : ''}`);
  for (const effect of input.sideEffects) lines.push(`  - ${effect}`);
  lines.push('', '## What a pass means', '', input.proves, '', '## Steps', '');
  for (const step of input.steps) {
    lines.push(
      `${String(step.index)}. ${tick(step.ok)} — ${step.description}${step.detail === undefined ? '' : `\n   - ${step.detail}`}`,
    );
  }
  if (input.abortedBy !== undefined) {
    lines.push('', '## Aborted', '', input.abortedBy);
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
