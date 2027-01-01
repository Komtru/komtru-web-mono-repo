import type { Metadata } from 'next';
import { AppShell } from '../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../src/shell/viewer';
import { ListingsScreen } from '../../../src/listings/ListingsScreen';

export const metadata: Metadata = { title: 'My listings' };

export default async function ListingsPage(): Promise<React.JSX.Element> {
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);

  return (
    <AppShell mode={mode} tab="shop" viewer={viewer}>
      <ListingsScreen certifiedMerchant={viewer.certifiedMerchant} />
    </AppShell>
  );
}
