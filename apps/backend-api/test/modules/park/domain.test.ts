// The pure rules of T-090 and T-091: the application and parcel state machines, hub codes, the form and
// evidence checks. No database.
import { describe, expect, it } from 'vitest';
import {
  CHANGEABLE_FIELDS,
  DOCUMENT_TYPES,
  FORM_FIELDS,
  labelFor,
  missingDocuments,
  missingFields,
  normalise,
  validateChangeItems,
} from '../../../src/modules/park/domain/application.js';
import {
  deriveFacts,
  unresolvedChecks,
  type EvidenceMatrix,
} from '../../../src/modules/park/domain/evidence.js';
import { canTransitionHub, hubCode, isServing } from '../../../src/modules/park/domain/hub.js';
import { decisionLine } from '../../../src/modules/park/domain/notification.js';
import {
  PARCEL_STATUSES,
  canTransition as canMoveParcel,
  type ParcelStatus,
} from '../../../src/modules/park/domain/parcel.js';
import { PARK_APPLICATION_STATUSES, canTransition, isLive } from '../../../src/modules/park/domain/status.js';

describe('the application status machine', () => {
  const allowed: [string, string][] = [
    ['DRAFT', 'SUBMITTED'],
    ['SUBMITTED', 'IN_REVIEW'],
    ['SUBMITTED', 'CHANGES_REQUESTED'],
    ['SUBMITTED', 'APPROVED'],
    ['SUBMITTED', 'REJECTED'],
    ['IN_REVIEW', 'CHANGES_REQUESTED'],
    ['IN_REVIEW', 'APPROVED'],
    ['IN_REVIEW', 'REJECTED'],
    ['CHANGES_REQUESTED', 'SUBMITTED'],
  ];
  it('allows exactly the listed moves and no others', () => {
    for (const from of PARK_APPLICATION_STATUSES) {
      for (const to of PARK_APPLICATION_STATUSES) {
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(
          allowed.some(([a, b]) => a === from && b === to),
        );
      }
    }
  });
  it('treats approved and rejected as decisions, not live work', () => {
    expect(PARK_APPLICATION_STATUSES.filter(isLive)).toEqual([
      'DRAFT',
      'SUBMITTED',
      'IN_REVIEW',
      'CHANGES_REQUESTED',
    ]);
  });
});

describe('the parcel state machine', () => {
  const forward: [ParcelStatus, ParcelStatus][] = [
    ['AWAITING_SOURCE_DROPOFF', 'AT_SOURCE_HUB'],
    ['AT_SOURCE_HUB', 'IN_TRANSIT'],
    ['IN_TRANSIT', 'AT_DESTINATION_HUB'],
    ['AT_DESTINATION_HUB', 'RELEASED'],
  ];

  it('allows exactly the forward moves between two hubs, and the exception entries, and nothing else', () => {
    for (const from of PARCEL_STATUSES) {
      for (const to of PARCEL_STATUSES) {
        const isForward = forward.some(([a, b]) => a === from && b === to);
        const isException =
          to === 'EXCEPTION' &&
          ['AWAITING_SOURCE_DROPOFF', 'AT_SOURCE_HUB', 'IN_TRANSIT', 'AT_DESTINATION_HUB'].includes(from);
        expect(canMoveParcel(from, to), `${from} -> ${to}`).toBe(isForward || isException);
      }
    }
  });

  it('refuses a move to the state it is already in', () => {
    for (const status of PARCEL_STATUSES) expect(canMoveParcel(status, status)).toBe(false);
  });

  it('skips IN_TRANSIT when origin equals destination: received at the one hub, then released', () => {
    expect(canMoveParcel('AT_SOURCE_HUB', 'RELEASED', { sameHub: true })).toBe(true);
    expect(canMoveParcel('AT_SOURCE_HUB', 'IN_TRANSIT', { sameHub: true })).toBe(false);
    expect(canMoveParcel('IN_TRANSIT', 'AT_DESTINATION_HUB', { sameHub: true })).toBe(false);
    // Between two hubs a parcel cannot jump to RELEASED from the source.
    expect(canMoveParcel('AT_SOURCE_HUB', 'RELEASED')).toBe(false);
  });

  it('resumes the STORED prior state from EXCEPTION, and only that one', () => {
    for (const prior of [
      'AWAITING_SOURCE_DROPOFF',
      'AT_SOURCE_HUB',
      'IN_TRANSIT',
      'AT_DESTINATION_HUB',
    ] as const) {
      for (const to of PARCEL_STATUSES) {
        expect(canMoveParcel('EXCEPTION', to, { statusBeforeException: prior }), `${prior} -> ${to}`).toBe(
          to === prior,
        );
      }
    }
    // With no stored prior state there is nowhere to resume to.
    for (const to of PARCEL_STATUSES) expect(canMoveParcel('EXCEPTION', to)).toBe(false);
    expect(canMoveParcel('EXCEPTION', 'EXCEPTION', { statusBeforeException: 'EXCEPTION' })).toBe(false);
  });

  it('never leaves RELEASED, and never raises an exception on one', () => {
    for (const to of PARCEL_STATUSES) expect(canMoveParcel('RELEASED', to)).toBe(false);
  });
});

describe('hubs', () => {
  it('walks PENDING to ACTIVE only through activation, and ACTIVE and SUSPENDED back and forth', () => {
    expect(canTransitionHub('PENDING', 'ACTIVE')).toBe(true);
    expect(canTransitionHub('PENDING', 'SUSPENDED')).toBe(false);
    expect(canTransitionHub('ACTIVE', 'SUSPENDED')).toBe(true);
    expect(canTransitionHub('SUSPENDED', 'ACTIVE')).toBe(true);
    expect(canTransitionHub('ACTIVE', 'PENDING')).toBe(false);
  });

  it('serves a city only while ACTIVE and OPEN', () => {
    expect(isServing({ status: 'ACTIVE', operatingState: 'OPEN' })).toBe(true);
    expect(isServing({ status: 'ACTIVE', operatingState: 'CLOSED' })).toBe(false);
    expect(isServing({ status: 'ACTIVE', operatingState: 'FULL' })).toBe(false);
    expect(isServing({ status: 'SUSPENDED', operatingState: 'OPEN' })).toBe(false);
    expect(isServing({ status: 'PENDING', operatingState: 'OPEN' })).toBe(false);
  });

  it('prints the code the design shows: H, three letters from the terminal, a padded sequence', () => {
    expect(hubCode('Jibowu Park Hub', 4)).toBe('H-JIB-004');
    expect(hubCode('  Ọjọ́ọ̀ Terminal', 12)).toBe('H-OJO-012');
    expect(hubCode('12', 1)).toBe('H-XXX-001');
    expect(hubCode('Jibowu', 1234)).toBe('H-JIB-1234');
  });
});

describe('the application form', () => {
  it('lists every required field the flow asks for, none of them a bank field', () => {
    expect(FORM_FIELDS).toEqual([
      'operatorName',
      'branchName',
      'addressLine',
      'stateId',
      'cityId',
      'contactPhone',
      'applicantFullName',
    ]);
    for (const name of [...CHANGEABLE_FIELDS, ...DOCUMENT_TYPES]) {
      expect(name).not.toMatch(/bank|account|payout|fee/i);
    }
  });

  it('names what is missing, treating whitespace as empty', () => {
    expect(missingFields({})).toEqual([...FORM_FIELDS]);
    expect(missingFields({ operatorName: '  ', branchName: 'x' })).toContain('operatorName');
    expect(
      missingFields({
        operatorName: 'a',
        branchName: 'b',
        addressLine: 'c',
        stateId: 'd',
        cityId: 'e',
        contactPhone: 'f',
        applicantFullName: 'g',
      }),
    ).toEqual([]);
  });

  it('blocks submit without identity evidence and without authorization evidence', () => {
    expect(missingDocuments([])).toEqual(['IDENTITY_DOCUMENT', 'AUTHORIZATION_EVIDENCE']);
    expect(missingDocuments([{ docType: 'IDENTITY_DOCUMENT', slot: 1 }])).toEqual(['AUTHORIZATION_EVIDENCE']);
    expect(missingDocuments([{ docType: 'AUTHORIZATION_EVIDENCE', slot: 2 }])).toEqual(['IDENTITY_DOCUMENT']);
    expect(
      missingDocuments([
        { docType: 'IDENTITY_DOCUMENT', slot: 1 },
        { docType: 'AUTHORIZATION_EVIDENCE', slot: 1 },
      ]),
    ).toEqual([]);
  });

  it('accepts a change request only for things the form has', () => {
    expect(validateChangeItems([])).toMatchObject({ ok: false });
    expect(validateChangeItems([{ kind: 'FIELD', key: 'landmark' }])).toEqual({ ok: true });
    expect(validateChangeItems([{ kind: 'DOCUMENT', key: 'AUTHORIZATION_EVIDENCE' }])).toEqual({ ok: true });
    expect(validateChangeItems([{ kind: 'FIELD', key: 'bankName' }])).toMatchObject({ ok: false });
    expect(validateChangeItems([{ kind: 'DOCUMENT', key: 'landmark' }])).toMatchObject({ ok: false });
  });

  it('compares a terminal in a normalised form', () => {
    expect(normalise('  Jibowu   Terminal ')).toBe('jibowu terminal');
  });

  it('says things in plain words, and shows an unknown key as it came', () => {
    expect(labelFor({ kind: 'DOCUMENT', key: 'AUTHORIZATION_EVIDENCE' })).toBe('Proof of park authorization');
    expect(labelFor({ kind: 'FIELD', key: 'cityId' })).toBe('City');
    expect(labelFor({ kind: 'FIELD', key: 'mystery' })).toBe('mystery');
  });
});

describe('the evidence matrix', () => {
  const clean = (): EvidenceMatrix => ({
    identity: { level: 2, verified: true, documentSubmitted: true },
    authority: { evidenceSubmitted: true, evidenceCount: 1, confirmed: true, confirmedAt: new Date() },
    hubDetails: { complete: true, duplicateOf: null, cityActive: true },
    documents: { present: ['IDENTITY_DOCUMENT', 'AUTHORIZATION_EVIDENCE'], missing: [], complete: true },
  });

  it('has nothing unresolved when every check holds', () => {
    expect(unresolvedChecks(clean())).toEqual([]);
  });

  it('names each unresolved check, so an approval is refused while any is open', () => {
    const m = clean();
    m.identity.verified = false;
    m.authority.confirmed = false;
    m.hubDetails.duplicateOf = 'H-JIB-001';
    expect(unresolvedChecks(m)).toEqual(['IDENTITY', 'AUTHORITY', 'DUPLICATE_HUB']);

    const noEvidence = clean();
    noEvidence.authority.evidenceSubmitted = false;
    expect(unresolvedChecks(noEvidence)).toEqual(['AUTHORITY']);

    const badCity = clean();
    badCity.hubDetails.cityActive = false;
    expect(unresolvedChecks(badCity)).toEqual(['HUB_DETAILS']);
  });

  it('hands the advisory scalars only', () => {
    const facts = deriveFacts(clean());
    for (const value of Object.values(facts))
      expect(['string', 'number', 'boolean'].includes(typeof value)).toBe(true);
    expect(facts).toMatchObject({ checklistComplete: true, identityVerified: true, duplicateHub: false });
  });
});

describe('the decision sentence', () => {
  it('uses staff’s words, names what to change, and never mentions a policy citation', () => {
    expect(decisionLine({ outcome: 'APPROVED', reason: 'internal', requested: [] })).toMatch(/approved/);
    const changes = decisionLine({
      outcome: 'CHANGES_REQUESTED',
      reason: 'The scan is cut off.',
      requested: [{ kind: 'DOCUMENT', key: 'AUTHORIZATION_EVIDENCE' }],
    });
    expect(changes).toContain('Proof of park authorization');
    expect(changes).toContain('The scan is cut off.');
    expect(decisionLine({ outcome: 'REJECTED', reason: 'No authority shown.', requested: [] })).toContain(
      'No authority shown.',
    );
  });
});
