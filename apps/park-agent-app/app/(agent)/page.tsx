'use client';

import { AgentFrame } from '../../src/shell/AgentFrame';
import { DashboardScreen } from '../../src/screens/DashboardScreen';

export default function HubPage(): React.JSX.Element {
  return (
    <AgentFrame>
      <DashboardScreen />
    </AgentFrame>
  );
}
