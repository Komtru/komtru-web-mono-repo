import type { Metadata } from 'next';
import { DisputeCase } from '../../../../src/disputes/DisputeCase';

export const metadata: Metadata = { title: 'Dispute' };

export default async function Page({
  params,
}: {
  params: Promise<{ disputeId: string }>;
}): Promise<React.JSX.Element> {
  const { disputeId } = await params;
  return <DisputeCase disputeId={disputeId} />;
}
