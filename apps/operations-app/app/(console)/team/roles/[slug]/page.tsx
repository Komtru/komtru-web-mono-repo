import type { Metadata } from 'next';
import { RoleDetail } from '../../../../../src/team/Role';

export const metadata: Metadata = { title: 'Role' };

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<React.JSX.Element> {
  const { slug } = await params;
  return <RoleDetail slug={slug} />;
}
