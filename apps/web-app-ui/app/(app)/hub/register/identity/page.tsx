import type { Metadata } from 'next';
import { ParkIdentity } from '../../../../../src/park/Identity';

export const metadata: Metadata = { title: 'Verify your identity' };

/** Per request: the Park Agent app's origin is read from the environment at run time. */
export const dynamic = 'force-dynamic';

/** PH2 (T-130). Drawn without the app shell, as the reference draws the flow: a task reached from Account. */
export default function Page(): React.JSX.Element {
  return <ParkIdentity />;
}
