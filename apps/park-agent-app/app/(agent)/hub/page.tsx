'use client';

import { AgentFrame } from '../../../src/shell/AgentFrame';
import { HubProfileScreen } from '../../../src/screens/HubProfileScreen';

export default function HubProfilePage(): React.JSX.Element {
  return (
    <AgentFrame title="Hub & Agent Profile" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <HubProfileScreen />
    </AgentFrame>
  );
}
