import type { Metadata } from 'next';
import { Onboarding } from '../../../../src/team/Onboarding';

export const metadata: Metadata = { title: 'Onboarding progress' };

export default function Page(): React.JSX.Element {
  return <Onboarding />;
}
