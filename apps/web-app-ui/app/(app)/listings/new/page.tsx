import type { Metadata } from 'next';
import { AppShell } from '../../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../../src/shell/viewer';
import { ListingEditor } from '../../../../src/listings/ListingEditor';

export const metadata: Metadata = { title: 'New listing' };

export default async function NewListingPage(): Promise<React.JSX.Element> {
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);

  return (
    <AppShell mode={mode} tab="shop" viewer={viewer}>
      <ListingEditor certifiedMerchant={viewer.certifiedMerchant} />
    </AppShell>
  );
}
