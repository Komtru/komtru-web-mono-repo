import type { Metadata } from 'next';
import { LogisticsPackageDetail } from '../../../../../src/logistics/Package';

export const metadata: Metadata = { title: 'Package' };

export default async function Page({
  params,
}: {
  params: Promise<{ packageId: string }>;
}): Promise<React.JSX.Element> {
  const { packageId } = await params;
  return <LogisticsPackageDetail packageId={packageId} />;
}
