'use client';

import { AgentFrame } from '../../../src/shell/AgentFrame';
import { ShiftScreen } from '../../../src/screens/ShiftScreen';

export default function ShiftPage(): React.JSX.Element {
  return (
    <AgentFrame title="Hub Hours" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <ShiftScreen />
    </AgentFrame>
  );
}
