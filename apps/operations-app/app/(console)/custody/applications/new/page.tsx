import type { Metadata } from 'next';
import { RegisterParkHub } from '../../../../../src/park/RegisterHub';

export const metadata: Metadata = { title: 'Register a Park hub' };

/** TO-PA6: TrustOps-led hub registration, for an agent doing it with a staff member in person. */
export default function Page(): React.JSX.Element {
  return <RegisterParkHub />;
}
