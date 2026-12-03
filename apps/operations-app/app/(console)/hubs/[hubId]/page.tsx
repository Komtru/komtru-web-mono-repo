import type { Metadata } from 'next';
import { ParkHub } from '../../../../src/park/ParkHub';

export const metadata: Metadata = { title: 'Hub' };

export default async function Page({
  params,
}: {
  params: Promise<{ hubId: string }>;
}): Promise<React.JSX.Element> {
  const { hubId } = await params;
  return <ParkHub hubId={hubId} />;
}
