import type { Metadata } from 'next';
import { Directory } from '../../../src/team/Directory';

export const metadata: Metadata = { title: 'Team & access' };

export default function Page(): React.JSX.Element {
  return <Directory />;
}
