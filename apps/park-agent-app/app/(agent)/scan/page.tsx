'use client';

import { AgentFrame } from '../../../src/shell/AgentFrame';
import { ScanScreen } from '../../../src/screens/ScanScreen';

export default function ScanPage(): React.JSX.Element {
  return (
    <AgentFrame title="Scan" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <ScanScreen />
    </AgentFrame>
  );
}
