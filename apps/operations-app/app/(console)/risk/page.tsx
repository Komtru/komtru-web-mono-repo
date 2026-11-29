import type { Metadata } from 'next';
import { RiskQueue } from '../../../src/risk/RiskQueue';

export const metadata: Metadata = { title: 'Fraud & Risk' };

export default function Page(): React.JSX.Element {
  return <RiskQueue />;
}
