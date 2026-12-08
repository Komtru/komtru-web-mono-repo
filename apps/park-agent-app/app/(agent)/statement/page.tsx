'use client';

import { AgentFrame } from '../../../src/shell/AgentFrame';
import { StatementScreen } from '../../../src/screens/StatementScreen';

export default function StatementPage(): React.JSX.Element {
  return (
    <AgentFrame title="Statement" back={{ label: 'Back to the hub dashboard', href: '/' }}>
      <StatementScreen />
    </AgentFrame>
  );
}
