import type { Metadata } from 'next';
import { AppShell } from '../../../../../src/shell/AppShell';
import { resolveMode, resolveViewer } from '../../../../../src/shell/viewer';
import { TradeByCode } from '../../../../../src/trade/TradeByCode';

/** The path segment as typed. A malformed escape is left as it is, and fails as "not a Trade Code". */
const typedCode = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

export const metadata: Metadata = { title: 'Leave a Review' };

/**
 * F-038: where the rating invitation lands. A notification names a trade by its Trade Code, not by the id
 * the app routes on, so the code is resolved here and the person is sent straight to the review form —
 * being asked to rate and then having to find the form is what "reachable" rules out.
 */
export default async function ReviewByCodePage({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<React.JSX.Element> {
  const { code } = await params;
  const viewer = await resolveViewer();
  const mode = await resolveMode(viewer);

  return (
    <AppShell mode={mode} tab="trades" viewer={viewer}>
      <TradeByCode typed={typedCode(code)} then="review" />
    </AppShell>
  );
}
