'use client';

import { AgentFrame } from '../../../src/shell/AgentFrame';
import { HandoversScreen } from '../../../src/screens/HandoversScreen';

export default function HandoversPage(): React.JSX.Element {
  return (
    <AgentFrame title="Handover log" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <HandoversScreen />
    </AgentFrame>
  );
}
