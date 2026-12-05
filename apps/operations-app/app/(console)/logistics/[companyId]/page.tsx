import type { Metadata } from 'next';
import { LogisticsCompanyDetail } from '../../../../src/logistics/Company';

export const metadata: Metadata = { title: 'Company' };

export default async function Page({
  params,
}: {
  params: Promise<{ companyId: string }>;
}): Promise<React.JSX.Element> {
  const { companyId } = await params;
  return <LogisticsCompanyDetail companyId={companyId} />;
}
