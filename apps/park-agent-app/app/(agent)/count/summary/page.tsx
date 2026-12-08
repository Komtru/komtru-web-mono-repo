'use client';

import { AgentFrame } from '../../../../src/shell/AgentFrame';
import { CountSummaryScreen } from '../../../../src/screens/CountSummaryScreen';

export default function CountSummaryPage(): React.JSX.Element {
  return (
    <AgentFrame title="Count Summary" back={{ label: 'Back', href: '/count' }}>
      <CountSummaryScreen />
    </AgentFrame>
  );
}
