// The mirror of logistics-ops' `auth/park.ts`: a courier operator who signs in here is sent to the
// logistics portal. Park is the one default company (`isDefault`); only that answer tells an agent
// from an operator, because both hold the LOGISTICS scope.
import type { LogisticsMe } from '@komtru/api-client';
import { safeNext } from './sign-in';

export type Destination = { kind: 'agent'; path: string } | { kind: 'logistics'; url: string };

/** `logisticsUrl` missing (an unconfigured environment) still keeps an operator out of the Park app. */
export function destinationFor(
  me: Pick<LogisticsMe, 'company'>,
  next: string | undefined,
  home: string,
  logisticsUrl: string | undefined,
): Destination {
  if (!me.company.isDefault)
    return { kind: 'logistics', url: logisticsUrl ?? 'https://logistics.komtru.com' };
  return { kind: 'agent', path: safeNext(next) ?? home };
}

/**
 * `NEXT_PUBLIC_KOMTRU_LOGISTICS_URL`, written out literally: Next inlines a public variable into the
 * client bundle only where it appears verbatim.
 */
export const logisticsUrl = (): string | undefined => {
  const value = process.env.NEXT_PUBLIC_KOMTRU_LOGISTICS_URL;
  return value === undefined || value === '' ? undefined : value;
};
