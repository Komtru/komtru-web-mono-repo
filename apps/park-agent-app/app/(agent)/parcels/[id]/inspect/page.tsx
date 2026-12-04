'use client';

import { useParams } from 'next/navigation';
import { InspectScreen } from '../../../../../src/screens/InspectScreen';
import { AgentFrame } from '../../../../../src/shell/AgentFrame';

export default function InspectPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  return (
    <AgentFrame title="Inspect" back={{ label: 'Back to the parcel', href: `/parcels/${id}` }}>
      <InspectScreen id={id} />
    </AgentFrame>
  );
}
