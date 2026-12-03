import type { Metadata } from 'next';
import { ParkAuthorization } from '../../../../../src/park/Authorization';

export const metadata: Metadata = { title: 'Prove park authorization' };

/** Per request: the Park Agent app's origin is read from the environment at run time. */
export const dynamic = 'force-dynamic';

/** PH3 (T-130). Drawn without the app shell, as the reference draws the flow: a task reached from Account. */
export default function Page(): React.JSX.Element {
  return <ParkAuthorization />;
}
