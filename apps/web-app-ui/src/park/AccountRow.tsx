'use client';

import { useMyParkApplication } from '@komtru/api-client/react';
import { SettingsRow } from '@komtru/ui-kit';
import { accountRowFor } from './rules';

/**
 * The Account list's Park Agent row (design §7.6), with its state read from the person's application: not set up,
 * started, in review, changes requested, not approved, or active (which leaves for `park.komtru.com`). Until the read
 * answers, or if it fails, the row is the one the server drew, so Account never waits on the application.
 */
export function ParkAgentRow({
  label,
  serverHref,
  serverStatus,
  parkUrl,
}: {
  label: string;
  serverHref: string;
  serverStatus: string | undefined;
  parkUrl: string;
}): React.JSX.Element {
  const application = useMyParkApplication();
  if (application.data === undefined) {
    return (
      <SettingsRow
        label={label}
        href={serverHref}
        {...(serverStatus === undefined ? {} : { sub: serverStatus })}
      />
    );
  }
  const row = accountRowFor(application.data, parkUrl);
  return (
    <SettingsRow
      label={label}
      href={row.href}
      sub={row.status}
      {...(row.external ? { external: true } : {})}
    />
  );
}
