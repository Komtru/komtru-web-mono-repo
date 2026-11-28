// Where a send to a person with no account goes (domain/address.ts): their address, opened from the
// row that holds it sealed, for the one channel that address can take.
//
// Called at dispatch and again by the send job, like `resolveDestination` for a user: a recipient who
// stopped being one in between — an invitation withdrawn, accepted or expired — resolves to nothing,
// and is not sent to.
import type { NotificationChannel } from '@komtru/shared-types';
import type { Db } from '../../../db/index.js';
import type { Encryption } from '../../../platform/crypto/encryption.js';
import type { Tx } from '../../../platform/events/publish.js';
import { pendingInvitationAddress } from '../../logistics/index.js';
import { parseAddressRef } from '../domain/address.js';
import type { Destination } from './recipients.service.js';

export interface AddressDeps {
  /**
   * Opens a sealed address. Optional so the many user-only call sites need not build one; an address
   * recipient met without it is a wiring bug, and throws.
   */
  encryption?: (() => Encryption) | undefined;
}

export async function resolveAddressRef(
  reader: Db | Tx,
  deps: AddressDeps,
  ref: string,
  channel: NotificationChannel,
): Promise<Destination | undefined> {
  const parsed = parseAddressRef(ref);
  if (!parsed) return undefined;
  if (!deps.encryption) throw new Error('notify: an address recipient reached code with no encryption');

  const invitation = await pendingInvitationAddress(reader, deps.encryption(), parsed.id);
  if (!invitation) return undefined;
  // An invitation is to one address on one channel: its email is never texted, its phone never emailed.
  const sendsOn: NotificationChannel = invitation.channel === 'EMAIL' ? 'EMAIL' : 'SMS';
  if (channel !== sendsOn) return undefined;
  return { address: [invitation.address], masked: invitation.masked };
}
