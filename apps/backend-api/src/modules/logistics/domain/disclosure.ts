// What a logistics company may be told about a trade, and when (owner decision, 2026-12-05).
//
// > A courier sees a working set, and only once it has ACCEPTED the package. On accept: the pickup
// > address, the delivery address, a short item description, and each party's FIRST NAME. Phone
// > numbers are revealed only at the pickup and the delivery step, not on the board. Before accept
// > a company sees the city and the item size and nothing else.
//
// This file is the whole of that rule, as pure functions over an address snapshot and an item spec.
// It is here rather than in the service for one reason: a disclosure boundary that lives inside a
// query is a boundary nobody can read, and one that lives inside a controller is a boundary the
// next route forgets. The service projects **through** these functions and never past them.
//
// Three properties are deliberate and are tested as properties, not as examples:
//
//  1. **A `PackagePlace` has no phone field at all.** Not a nulled one — none. The response schema
//     in shared-types is strict, so the mount's response validation is a second wall behind this
//     one: a number that found its way into the projection becomes a failed response rather than a
//     leak. A number is only ever answered by `contactFor`, one step at a time.
//  2. **The item is read through an allowlist of spec keys**, never by copying the spec. A
//     category's spec also carries the serial number or IMEI (`config/domain/standards.ts`), and a
//     category added next year may carry anything at all; an allowlist is the only shape of this
//     function that cannot leak a field nobody has thought about yet.
//  3. **A name is a first name, taken from the address the party wrote themselves**, never from
//     their identity profile. Nothing authorises disclosing a KYC-derived name to a LOGISTICS
//     session (the same question was parked for Park in F-061); the recipient line is what that
//     party typed for exactly this purpose, and it is also who the courier will actually meet.
import {
  PACKAGE_CONTACT_STAGE,
  type PackageContact,
  type PackageContactStep,
  type PackageDisclosureLevel,
  type PackageItem,
  type PackagePlace,
  type PackageStatus,
} from '@komtru/shared-types';
import { ApiError } from '../../../platform/errors.js';

/**
 * The level a stage discloses at.
 *
 * `REQUESTED` is the board — a company deciding whether to take the job. Everything from the accept
 * onwards is the working set. A `REJECTED` package drops back to the board: the company turned the
 * job down, and a refusal must not be a way to keep what accepting would have shown.
 */
export const disclosureFor = (status: PackageStatus): PackageDisclosureLevel =>
  status === 'REQUESTED' || status === 'REJECTED' ? 'BOARD' : 'WORKING';

/** A string with something in it, trimmed, or null. Used for every field below. */
const text = (value: unknown, max = 200): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
};

const snapshotOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** The first word of what that party typed, or null. Never the surname. */
export const firstNameOf = (value: unknown): string | null => {
  const whole = text(value, 100);
  return whole === null ? null : (text(whole.split(/\s+/)[0], 60) ?? null);
};

const uuidish = (value: unknown): string | null => text(value, 64);

/** The city a snapshot points at, for the geo lookup the projection needs. Null for anything else. */
export const addressCityId = (snapshot: unknown): string | null => uuidish(snapshotOf(snapshot)?.['city_id']);

export const addressStateId = (snapshot: unknown): string | null =>
  uuidish(snapshotOf(snapshot)?.['state_id']);

/**
 * One end of the journey, at the level the stage allows.
 *
 * The city and the state are filled at both levels — a company cannot decide whether to take a job
 * without knowing where it runs between, and a city names no one. Everything that could identify a
 * person waits for the accept.
 */
export function placeFor(
  snapshot: unknown,
  level: PackageDisclosureLevel,
  names: { city: string | null; state: string | null },
): PackagePlace {
  const address = snapshotOf(snapshot);
  const working = level === 'WORKING' && address !== null;
  return {
    city: names.city,
    state: names.state,
    streetLine: working ? text(address['street']) : null,
    landmark: working ? text(address['landmark']) : null,
    firstName: working ? firstNameOf(address['recipient']) : null,
  };
}

/** The only spec keys a courier is ever shown, in the order a description prefers them. */
const DESCRIPTION_KEYS = ['title', 'name'] as const;
const BRAND_KEYS = ['brand', 'model'] as const;
const SIZE_KEY = 'size';
const DESCRIPTION_MAX = 80;

/**
 * The parcel, at the level the stage allows: the size on the board, a short description once the
 * job is taken on.
 *
 * **Komtru stores no parcel size.** `size` is the item spec's own declared size, which only a
 * category whose standard defines one carries (Fashion does; Electronics does not), so it is honestly
 * null rather than invented for the rest. A real parcel size would be a new field on the ship step
 * and therefore a migration — see the F-066 note in FEATURE_MAP.
 */
export function itemFor(spec: unknown, level: PackageDisclosureLevel): PackageItem {
  const fields = snapshotOf(spec);
  if (fields === null) return { size: null, description: null };
  const size = text(fields[SIZE_KEY], 40);
  if (level === 'BOARD') return { size, description: null };

  const branded = BRAND_KEYS.map((key) => text(fields[key], DESCRIPTION_MAX)).filter(
    (value): value is string => value !== null,
  );
  const described =
    branded.length > 0
      ? branded.join(' ')
      : (DESCRIPTION_KEYS.map((key) => text(fields[key], DESCRIPTION_MAX)).find((value) => value !== null) ??
        null);
  return { size, description: described === null ? null : described.slice(0, DESCRIPTION_MAX) };
}

/** May this step's number be asked for at this stage? Exactly one stage each, and no other. */
export const contactStepAllowed = (status: PackageStatus, step: PackageContactStep): boolean =>
  PACKAGE_CONTACT_STAGE[step] === status;

/**
 * The 409 for a number asked for at the wrong moment — before the step, and equally after it, so a
 * company that has finished with a parcel keeps no standing way back to somebody's phone.
 */
export const contactNotAvailable = (status: PackageStatus, step: PackageContactStep): ApiError =>
  new ApiError(
    409,
    'CONTACT_NOT_AVAILABLE',
    step === 'PICKUP' ? 'Not yet at the pickup step' : 'Not at the delivery step',
    step === 'PICKUP'
      ? `A pickup number is shown while a package is ACCEPTED and waiting to be collected. This one is ${status}.`
      : `A delivery number is shown while a package is SHIPPED and out for delivery. This one is ${status}.`,
    undefined,
    { status, step, revealedAt: PACKAGE_CONTACT_STAGE[step] },
  );

/** The number for one step, with the same first name the place shows. Never a surname, never both ends. */
export const contactFor = (snapshot: unknown, step: PackageContactStep): PackageContact => {
  const address = snapshotOf(snapshot);
  return {
    step,
    firstName: firstNameOf(address?.['recipient']),
    phone: address === null ? null : text(address['phone'], 32),
  };
};
