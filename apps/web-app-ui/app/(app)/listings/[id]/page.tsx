import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppShell } from '../../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../../src/shell/viewer';
import { ListingEditor } from '../../../../src/listings/ListingEditor';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata: Metadata = { title: 'Edit listing' };

export default async function EditListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);

  return (
    <AppShell mode={mode} tab="shop" viewer={viewer}>
      <ListingEditor id={id} certifiedMerchant={viewer.certifiedMerchant} />
    </AppShell>
  );
}
