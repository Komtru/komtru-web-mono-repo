import type { Metadata } from 'next';
import { readParkUrl, webAppEnv } from '../../../../src/app-config';
import { ParkRegister } from '../../../../src/park/Register';

export const metadata: Metadata = { title: 'Register a Park Hub' };

/** Per request: the Park Agent app's origin is read from the environment at run time. */
export const dynamic = 'force-dynamic';

/** PH1 (T-130). Drawn without the app shell, as the reference draws the flow: a task reached from Account. */
export default function Page(): React.JSX.Element {
  const parkUrl = readParkUrl(webAppEnv());
  return <ParkRegister parkUrl={parkUrl} />;
}
