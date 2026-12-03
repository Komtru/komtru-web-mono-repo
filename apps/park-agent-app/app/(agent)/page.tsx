'use client';

import { AgentFrame } from '../../src/shell/AgentFrame';
import { HubScreen } from '../../src/hub/HubScreen';

export default function HubPage(): React.JSX.Element {
  return (
    <AgentFrame current="hub" title="My hub" description="Park Agent">
      {({ me }) => <HubScreen me={me} />}
    </AgentFrame>
  );
}
