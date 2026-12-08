import type { Metadata } from 'next';
import { Roles } from '../../../../src/team/Roles';

export const metadata: Metadata = { title: 'Roles & privileges' };

export default function Page(): React.JSX.Element {
  return <Roles />;
}
