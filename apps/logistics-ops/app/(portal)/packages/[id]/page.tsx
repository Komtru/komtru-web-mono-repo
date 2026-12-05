'use client';

import { useParams } from 'next/navigation';
import { PackageDetailScreen } from '../../../../src/packages/PackageDetailScreen';
import { PortalFrame } from '../../../../src/shell/PortalFrame';

/**
 * The id in the path names a **package**, never a company: the platform resolves the company from
 * the session and answers 404 for another company's package, identically to one that never existed.
 * An id this portal cannot see is simply not here, which is what the screen says.
 */
export default function PackagePage(): React.JSX.Element {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === 'string' ? params.id : '';

  return (
    <PortalFrame current="packages" title="Package" description="One package and its pipeline">
      {({ me }) => <PackageDetailScreen me={me} id={id} />}
    </PortalFrame>
  );
}
