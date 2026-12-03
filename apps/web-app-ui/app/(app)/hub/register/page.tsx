import type { Metadata } from 'next';
import { readParkUrl, webAppEnv } from '../../../../src/app-config';
import { AppShell } from '../../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../../src/shell/viewer';
import { ParkRegister } from '../../../../src/park/Register';

export const metadata: Metadata = { title: 'Register a Park Hub' };

/** Per request: the shell is a fact about the person signed in. */
export const dynamic = 'force-dynamic';

/** PH1 (T-130). No tab is marked: this is a flow reached from Account, not a tab. */
export default async function Page(): Promise<React.JSX.Element> {
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);
  const parkUrl = readParkUrl(webAppEnv());
  return (
    <AppShell mode={mode} viewer={viewer}>
      <ParkRegister parkUrl={parkUrl} />
    </AppShell>
  );
}
