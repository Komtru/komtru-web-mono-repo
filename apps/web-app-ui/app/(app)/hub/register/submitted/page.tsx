import type { Metadata } from 'next';
import { ParkSubmitted } from '../../../../../src/park/Submitted';

export const metadata: Metadata = { title: 'Application submitted' };

/** Per request: the Park Agent app's origin is read from the environment at run time. */
export const dynamic = 'force-dynamic';

/** PH6 (T-130). Drawn without the app shell, as the reference draws the flow: a task reached from Account. */
export default function Page(): React.JSX.Element {
  return <ParkSubmitted />;
}
