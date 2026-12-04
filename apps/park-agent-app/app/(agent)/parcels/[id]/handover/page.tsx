'use client';

import { useParams } from 'next/navigation';
import { HandoverScreen } from '../../../../../src/screens/HandoverScreen';
import { AgentFrame } from '../../../../../src/shell/AgentFrame';

export default function HandoverPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  return (
    <AgentFrame title="Handover" back={{ label: 'Back to the parcel', href: `/parcels/${id}` }}>
      <HandoverScreen id={id} />
    </AgentFrame>
  );
}
