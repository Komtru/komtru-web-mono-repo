import type { Metadata } from 'next';
import { Person } from '../../../../../src/team/Person';

export const metadata: Metadata = { title: 'Person' };

export default async function Page({
  params,
}: {
  params: Promise<{ userId: string }>;
}): Promise<React.JSX.Element> {
  const { userId } = await params;
  return <Person userId={userId} />;
}
