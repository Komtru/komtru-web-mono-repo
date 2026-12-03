import type { Metadata } from 'next';
import { ParkReview } from '../../../../../src/park/Review';

export const metadata: Metadata = { title: 'Review your application' };

/** Per request: the Park Agent app's origin is read from the environment at run time. */
export const dynamic = 'force-dynamic';

/** PH5 (T-130). Drawn without the app shell, as the reference draws the flow: a task reached from Account. */
export default function Page(): React.JSX.Element {
  return <ParkReview />;
}
