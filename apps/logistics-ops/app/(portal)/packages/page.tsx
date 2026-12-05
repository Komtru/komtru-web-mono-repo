'use client';

import { PackagesScreen } from '../../../src/packages/PackagesScreen';
import { PortalFrame } from '../../../src/shell/PortalFrame';

export default function PackagesPage(): React.JSX.Element {
  return (
    <PortalFrame current="packages" title="Packages" description="What your company has been asked to carry">
      {({ me }) => <PackagesScreen me={me} />}
    </PortalFrame>
  );
}
