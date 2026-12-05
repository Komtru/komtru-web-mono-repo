import type { Metadata } from 'next';
import { LogisticsCompanies } from '../../../src/logistics/Companies';

export const metadata: Metadata = { title: 'Courier companies' };

export default function Page(): React.JSX.Element {
  return <LogisticsCompanies />;
}
