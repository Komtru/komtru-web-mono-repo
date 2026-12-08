'use client';

import { AgentFrame } from '../../../src/shell/AgentFrame';
import { CountStartScreen } from '../../../src/screens/CountStartScreen';

export default function CountStartPage(): React.JSX.Element {
  return (
    <AgentFrame title="Count the Hub" back={{ label: 'Back', href: '/' }}>
      <CountStartScreen />
    </AgentFrame>
  );
}
