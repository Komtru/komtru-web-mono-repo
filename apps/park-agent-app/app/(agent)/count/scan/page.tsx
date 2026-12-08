'use client';

import { AgentFrame } from '../../../../src/shell/AgentFrame';
import { CountScanScreen } from '../../../../src/screens/CountScanScreen';

export default function CountScanPage(): React.JSX.Element {
  return (
    <AgentFrame title="Counting" back={{ label: 'Back', href: '/count' }}>
      <CountScanScreen />
    </AgentFrame>
  );
}
