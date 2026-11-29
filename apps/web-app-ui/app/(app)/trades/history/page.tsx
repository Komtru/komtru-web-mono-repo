import type { Metadata } from 'next';
import { AppShell } from '../../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../../src/shell/viewer';
import { TradeHistory } from '../../../../src/trade/lifecycle/TradeHistory';

export const metadata: Metadata = { title: 'History' };

/** SP-M21 (F-031): every trade, by month, with search. A static route, so it wins over `/trades/[code]`. */
export default async function TradeHistoryPage(): Promise<React.JSX.Element> {
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);

  return (
    <AppShell mode={mode} tab="trades" viewer={viewer}>
      <TradeHistory />
    </AppShell>
  );
}
