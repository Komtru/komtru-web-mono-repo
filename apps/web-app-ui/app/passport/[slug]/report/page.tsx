import type { Metadata } from 'next';
import { PublicShell } from '@komtru/ui-kit';
import { ReportOrBlock } from '../../../../src/passport/ReportOrBlock';

export const metadata: Metadata = { title: 'Report or Block' };

/** I4: reachable from the profile before any Trade exists. Submitting needs a signed-in person. */
export default async function PassportReportPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<React.JSX.Element> {
  const { slug } = await params;

  return (
    <PublicShell brandLabel="Komtru">
      <ReportOrBlock slug={slug} />
    </PublicShell>
  );
}
