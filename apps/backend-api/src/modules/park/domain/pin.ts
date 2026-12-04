// How a handover PIN is stored and checked (design §7.2). Pure: the hasher is an argument, so this
// file holds no key material and is testable without one.
//
// The hashed value is `<parcelId>:<leg>:<pin>`, not the four digits alone. The domain separation in
// `hmac()` already stops a PIN digest being mistaken for an OTP digest; binding the parcel and the
// leg into the value stops the other confirmation — a digest lifted from one parcel's row matching
// the same four digits on another parcel's, which with 10^4 PINs and a few thousand parcels is a
// collision somebody can go looking for.
import type { HmacHasher } from '../../../platform/crypto/hmac.js';
import { PIN_HMAC_DOMAIN } from './custody.js';

/** The two legs a PIN authorises: the seller's drop-off, and the buyer's pickup. */
export const PIN_LEGS = ['DROPOFF', 'PICKUP'] as const;
export type PinLeg = (typeof PIN_LEGS)[number];

export interface PinSubject {
  parcelId: string;
  leg: PinLeg;
  pin: string;
}

const value = ({ parcelId, leg, pin }: PinSubject): string => `${parcelId}:${leg}:${pin}`;

/** Hex, because `park_handover_pins.pin_hash` is `text`. */
export const hashPin = (hasher: HmacHasher, subject: PinSubject): string =>
  hasher.hmac(PIN_HMAC_DOMAIN, value(subject)).toString('hex');

/**
 * Constant-time check against a stored digest (§7.2: "validation is constant-time").
 *
 * A malformed stored digest is a mismatch rather than a throw: `Buffer.from(x, 'hex')` drops
 * non-hex characters silently, so a corrupted row would otherwise be compared as a shorter buffer,
 * and `timingSafeEqualBuffers` reports a length mismatch as a mismatch anyway.
 */
export const matchesPin = (hasher: HmacHasher, subject: PinSubject, storedHex: string): boolean =>
  hasher.matches(PIN_HMAC_DOMAIN, value(subject), Buffer.from(storedHex, 'hex'));
