import type { Metadata } from 'next';
import { PublicShell } from '@komtru/ui-kit';
import { PassportTabs } from '../../../../src/passport/PassportTabs';
import { tabOf } from '../../../../src/passport/tabs';

export const metadata: Metadata = { title: 'Seller profile' };

/** I2: the profile's Listings, Reviews and About, as one page with three views (`?tab=`). */
export default async function PassportListingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}): Promise<React.JSX.Element> {
  const { slug } = await params;
  const { tab } = await searchParams;

  return (
    <PublicShell brandLabel="Komtru">
      <PassportTabs slug={slug} tab={tabOf(tab)} />
    </PublicShell>
  );
}
