import type { Metadata } from 'next';
import { Approvals } from '../../../../src/team/Approvals';

export const metadata: Metadata = { title: 'Tiers & approvals' };

export default function Page(): React.JSX.Element {
  return <Approvals />;
}
