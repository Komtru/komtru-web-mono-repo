'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { AgentFrame } from '../../../src/shell/AgentFrame';
import { ArrivalScreen } from '../../../src/screens/ArrivalScreen';

function Arrival(): React.JSX.Element {
  return <ArrivalScreen initialReference={useSearchParams().get('reference') ?? ''} />;
}

export default function ArrivalPage(): React.JSX.Element {
  return (
    <AgentFrame title="Log Arrival" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <Suspense fallback={null}>
        <Arrival />
      </Suspense>
    </AgentFrame>
  );
}
