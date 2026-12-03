import type { Metadata } from 'next';
import { readParkUrl, webAppEnv } from '../../../../src/app-config';
import { ParkStatus } from '../../../../src/park/Status';

export const metadata: Metadata = { title: 'Your hub application' };

/** Per request: the Park Agent app's origin is read from the environment at run time. */
export const dynamic = 'force-dynamic';

/** PA7 (T-130). Drawn without the app shell, as the reference draws the flow: a task reached from Account. */
export default function Page(): React.JSX.Element {
  const parkUrl = readParkUrl(webAppEnv());
  return <ParkStatus parkUrl={parkUrl} />;
}
