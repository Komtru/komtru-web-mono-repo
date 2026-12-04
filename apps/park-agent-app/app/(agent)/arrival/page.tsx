'use client';

import { AgentFrame } from '../../../src/shell/AgentFrame';
import { ArrivalScreen } from '../../../src/screens/ArrivalScreen';

export default function ArrivalPage(): React.JSX.Element {
  return (
    <AgentFrame title="Log Arrival" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <ArrivalScreen />
    </AgentFrame>
  );
}
