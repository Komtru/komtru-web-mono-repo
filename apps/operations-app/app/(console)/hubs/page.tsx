import type { Metadata } from 'next';
import { ParkHubs } from '../../../src/park/ParkHubs';

export const metadata: Metadata = { title: 'Park Hubs' };

export default function Page(): React.JSX.Element {
  return <ParkHubs />;
}
