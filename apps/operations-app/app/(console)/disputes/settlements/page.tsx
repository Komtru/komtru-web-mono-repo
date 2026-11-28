import type { Metadata } from 'next';
import { Settlements } from '../../../../src/disputes/Settlements';

export const metadata: Metadata = { title: 'Returns & settlements' };

export default function Page(): React.JSX.Element {
  return <Settlements />;
}
