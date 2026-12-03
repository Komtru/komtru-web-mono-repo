import type { Metadata } from 'next';
import { AppShell } from '../../../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../../../src/shell/viewer';
import { ParkTerms } from '../../../../../src/park/Terms';

export const metadata: Metadata = { title: 'Hub terms' };

/** Per request: the shell is a fact about the person signed in. */
export const dynamic = 'force-dynamic';

/** PH4 (T-130). No tab is marked: this is a flow reached from Account, not a tab. */
export default async function Page(): Promise<React.JSX.Element> {
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);
  return (
    <AppShell mode={mode} viewer={viewer}>
      <ParkTerms />
    </AppShell>
  );
}
