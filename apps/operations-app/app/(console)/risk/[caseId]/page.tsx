import type { Metadata } from 'next';
import { RiskCase } from '../../../../src/risk/RiskCase';

export const metadata: Metadata = { title: 'Risk case' };

export default async function Page({
  params,
}: {
  params: Promise<{ caseId: string }>;
}): Promise<React.JSX.Element> {
  const { caseId } = await params;
  return <RiskCase caseId={caseId} />;
}
