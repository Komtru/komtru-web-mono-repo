import type { Metadata } from 'next';
import { LogisticsPackages } from '../../../../src/logistics/Packages';

export const metadata: Metadata = { title: 'Packages' };

// `companyId` arrives in the query string, from a company's own page. Read here, in the server
// component, rather than through `useSearchParams`: that hook forces every page under it into a
// Suspense boundary at build time, and this is one optional string.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.JSX.Element> {
  const query = await searchParams;
  const asked = query['companyId'];
  const companyId = typeof asked === 'string' ? asked : '';
  return <LogisticsPackages companyId={companyId} />;
}
