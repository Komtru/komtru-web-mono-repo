'use client';

import { useParams } from 'next/navigation';
import { ParcelScreen } from '../../../../src/screens/ParcelScreen';
import { AgentFrame } from '../../../../src/shell/AgentFrame';

export default function ParcelPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  return (
    <AgentFrame title="Parcel" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <ParcelScreen id={id} />
    </AgentFrame>
  );
}
