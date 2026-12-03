import type { Metadata } from 'next';
import { ParkChanges } from '../../../../../src/park/Changes';

export const metadata: Metadata = { title: 'Changes requested' };

/** Per request: the Park Agent app's origin is read from the environment at run time. */
export const dynamic = 'force-dynamic';

/** PA8 (T-130). Drawn without the app shell, as the reference draws the flow: a task reached from Account. */
export default function Page(): React.JSX.Element {
  return <ParkChanges />;
}
