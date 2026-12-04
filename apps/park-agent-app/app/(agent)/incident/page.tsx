'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { isIncidentReason } from '../../../src/hubs/incident';
import { IncidentScreen } from '../../../src/screens/IncidentScreen';
import { AgentFrame } from '../../../src/shell/AgentFrame';

function Incident(): React.JSX.Element {
  const search = useSearchParams();
  const reason = search.get('reason');
  return (
    <IncidentScreen
      parcelId={search.get('parcel') ?? undefined}
      reason={isIncidentReason(reason) ? reason : undefined}
    />
  );
}

export default function IncidentPage(): React.JSX.Element {
  return (
    <AgentFrame title="Report an incident" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <Suspense fallback={null}>
        <Incident />
      </Suspense>
    </AgentFrame>
  );
}
