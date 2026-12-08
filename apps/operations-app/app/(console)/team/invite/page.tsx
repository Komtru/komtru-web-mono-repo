import type { Metadata } from 'next';
import { InviteMember } from '../../../../src/team/Invite';

export const metadata: Metadata = { title: 'Invite a team member' };

export default function Page(): React.JSX.Element {
  return <InviteMember />;
}
