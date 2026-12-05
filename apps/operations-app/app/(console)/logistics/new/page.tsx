import type { Metadata } from 'next';
import { OnboardLogisticsCompany } from '../../../../src/logistics/Onboard';

export const metadata: Metadata = { title: 'Onboard a company' };

export default function Page(): React.JSX.Element {
  return <OnboardLogisticsCompany />;
}
