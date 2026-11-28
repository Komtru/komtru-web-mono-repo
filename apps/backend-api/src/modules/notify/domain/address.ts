// A recipient with no Komtru account yet (F-065, owner ruling 2026-11-28).
//
// Notify is addressed by user: a user's email, phone and devices are read from identity every time,
// and never copied here. A person who has been invited but has not signed up has no user row, so they
// are named instead by a REFERENCE to the row that holds their address, sealed: `<kind>:<id>`. The
// address is opened from that row at dispatch and again at send time (services/address.service.ts),
// exactly as a user's contacts are re-read, so it is never stored or queued by notify.
//
// One kind today. Adding one is a security decision — it lets notify write to an address nobody has
// proven — so it needs a deploy and a review, never a row an operator can insert.

export const ADDRESS_KINDS = ['logistics.invitation'] as const;
export type AddressKind = (typeof ADDRESS_KINDS)[number];

export const addressRef = (kind: AddressKind, id: string): string => `${kind}:${id}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The kind and id of a ref, or null for anything this build did not write. */
export function parseAddressRef(ref: string): { kind: AddressKind; id: string } | null {
  const at = ref.lastIndexOf(':');
  if (at <= 0) return null;
  const kind = ref.slice(0, at);
  const id = ref.slice(at + 1);
  if (!(ADDRESS_KINDS as readonly string[]).includes(kind) || !UUID.test(id)) return null;
  return { kind: kind as AddressKind, id };
}
