import type { Metadata } from 'next';
import { AppShell } from '../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../src/shell/viewer';
import { ScanTradeCode } from '../../../src/trade/lifecycle/ScanTradeCode';

export const metadata: Metadata = { title: 'Scan a Trade Code' };

/** SP-M20 (F-031): scan a Trade Code. */
export default async function ScanPage(): Promise<React.JSX.Element> {
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);

  return (
    <AppShell mode={mode} tab="trades" viewer={viewer}>
      <ScanTradeCode />
    </AppShell>
  );
}
