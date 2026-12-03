import type { Metadata } from 'next';
import { ParkReview } from '../../../../../src/park/ParkReview';

export const metadata: Metadata = { title: 'Hub application' };

export default async function Page({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}): Promise<React.JSX.Element> {
  const { applicationId } = await params;
  return <ParkReview applicationId={applicationId} />;
}
