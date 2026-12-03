import type { Metadata } from 'next';
import { ParkQueue } from '../../../../src/park/ParkQueue';

export const metadata: Metadata = { title: 'Park network applications' };

export default function Page(): React.JSX.Element {
  return <ParkQueue />;
}
