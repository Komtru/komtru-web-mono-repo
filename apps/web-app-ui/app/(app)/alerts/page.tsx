import type { Metadata } from 'next';
import { AppShell } from '../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../src/shell/viewer';
import { Notifications } from '../../../src/notifications/Notifications';

export const metadata: Metadata = { title: 'Notifications' };

/** SP-M24 (F-031): the durable notification list, reached from the bell in the top bar. */
export default async function AlertsPage(): Promise<React.JSX.Element> {
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);

  return (
    <AppShell mode={mode} viewer={viewer}>
      <Notifications />
    </AppShell>
  );
}
