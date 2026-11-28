import type { Metadata } from 'next';
import { DisputeQueue } from '../../../src/disputes/DisputeQueue';

export const metadata: Metadata = { title: 'Disputes' };

export default function Page(): React.JSX.Element {
  return <DisputeQueue />;
}
