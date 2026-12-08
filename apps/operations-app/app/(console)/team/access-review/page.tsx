import type { Metadata } from 'next';
import { AccessReview } from '../../../../src/team/AccessReview';

export const metadata: Metadata = { title: 'Access review' };

export default function Page(): React.JSX.Element {
  return <AccessReview />;
}
