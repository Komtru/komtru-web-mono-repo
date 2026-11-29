import type { Metadata } from 'next';
import { Compliance } from '../../../../src/risk/Compliance';

export const metadata: Metadata = { title: 'Compliance & legal' };

export default function Page(): React.JSX.Element {
  return <Compliance />;
}
