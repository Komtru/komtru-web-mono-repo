// T-092's pure rules: leg detection, the hub a step belongs to, the flag it needs, and the seal
// verdict. No database — every custody decision that can be made without one is made here, so the
// integration suite is left testing the parts that genuinely need Postgres.
import { describe, expect, it } from 'vitest';
import {
  CUSTODY_FLAGS,
  FLAGS_FOR_ACTION,
  INSPECTABLE,
  PIN_DIGITS,
  PIN_HMAC_DOMAIN,
  PIN_MAX_ATTEMPTS,
  canInspect,
  canMove,
  canRelease,
  custodyHubId,
  intakeStep,
  isFinalHub,
  isSameHub,
  requiresOpenHub,
  sealRaisesException,
  sourceHubId,
  transitionContext,
  type ParcelFacts,
} from '../../../src/modules/park/domain/custody.js';
import {
  parkParcelException,
  parkParcelInspected,
  parkParcelReceived,
  parkParcelReleased,
} from '../../../src/modules/park/domain/events.js';
import { PARCEL_STATUSES, type ParcelStatus } from '../../../src/modules/park/domain/parcel.js';

const ORIGIN = '11111111-1111-4111-8111-111111111111';
const DESTINATION = '22222222-2222-4222-8222-222222222222';

const parcel = (overrides: Partial<ParcelFacts> = {}): ParcelFacts => ({
  status: 'AWAITING_SOURCE_DROPOFF',
  originHubId: ORIGIN,
  destinationHubId: DESTINATION,
  statusBeforeException: null,
  ...overrides,
});

describe('the PIN constants', () => {
  it('are design §7.2 verbatim', () => {
    expect(PIN_DIGITS).toBe(4);
    expect(PIN_MAX_ATTEMPTS).toBe(3);
  });

  it('separate the PIN domain from every other low-entropy secret', () => {
    expect(PIN_HMAC_DOMAIN).toBe('park.handover-pin');
    // An OTP and a PIN must never share a domain: a leaked row from one table would otherwise
    // confirm a guess against the other.
    expect(PIN_HMAC_DOMAIN).not.toBe('otp');
  });
});

describe('the hub a step belongs to', () => {
  it('is the origin hub for the source leg and the destination hub for the rest', () => {
    expect(sourceHubId(parcel())).toBe(ORIGIN);
    expect(custodyHubId(parcel({ status: 'AWAITING_SOURCE_DROPOFF' }))).toBe(ORIGIN);
    expect(custodyHubId(parcel({ status: 'AT_SOURCE_HUB' }))).toBe(ORIGIN);
    expect(custodyHubId(parcel({ status: 'IN_TRANSIT' }))).toBe(DESTINATION);
    expect(custodyHubId(parcel({ status: 'AT_DESTINATION_HUB' }))).toBe(DESTINATION);
    expect(custodyHubId(parcel({ status: 'RELEASED' }))).toBe(DESTINATION);
  });

  it('treats a parcel with no origin hub as one hub at both ends', () => {
    const noOrigin = parcel({ originHubId: null });
    expect(isSameHub(noOrigin)).toBe(true);
    expect(sourceHubId(noOrigin)).toBe(DESTINATION);
    expect(custodyHubId(noOrigin)).toBe(DESTINATION);
  });

  it('treats origin = destination as one hub at both ends', () => {
    expect(isSameHub(parcel({ originHubId: DESTINATION }))).toBe(true);
    expect(isSameHub(parcel())).toBe(false);
  });

  it('resolves a frozen parcel through the state it will resume to', () => {
    expect(custodyHubId(parcel({ status: 'EXCEPTION', statusBeforeException: 'AT_SOURCE_HUB' }))).toBe(
      ORIGIN,
    );
    expect(custodyHubId(parcel({ status: 'EXCEPTION', statusBeforeException: 'AT_DESTINATION_HUB' }))).toBe(
      DESTINATION,
    );
  });
});

describe('leg detection', () => {
  it('asks for the seller’s drop-off PIN on the source leg and nothing on the destination leg', () => {
    expect(intakeStep(parcel({ status: 'AWAITING_SOURCE_DROPOFF' }))).toEqual({
      leg: 'SOURCE',
      hubId: ORIGIN,
      to: 'AT_SOURCE_HUB',
      pinLeg: 'DROPOFF',
      kind: 'DROPOFF_RECEIVED',
    });
    expect(intakeStep(parcel({ status: 'IN_TRANSIT' }))).toEqual({
      leg: 'DESTINATION',
      hubId: DESTINATION,
      to: 'AT_DESTINATION_HUB',
      pinLeg: null,
      kind: 'ARRIVAL_LOGGED',
    });
  });

  it('finds no intake in any other state, so an arrival there is a 409 and not a second receipt', () => {
    const waiting: ParcelStatus[] = ['AWAITING_SOURCE_DROPOFF', 'IN_TRANSIT'];
    for (const status of PARCEL_STATUSES.filter((s) => !waiting.includes(s))) {
      expect(intakeStep(parcel({ status, statusBeforeException: 'AT_SOURCE_HUB' })), status).toBeUndefined();
    }
  });

  it('sends a single-hub parcel’s drop-off to the one hub it has', () => {
    expect(intakeStep(parcel({ originHubId: null }))?.hubId).toBe(DESTINATION);
    expect(intakeStep(parcel({ originHubId: DESTINATION }))?.hubId).toBe(DESTINATION);
  });
});

describe('the state machine, as the services ask it', () => {
  it('carries the parcel’s own sameHub and prior state into canTransition', () => {
    expect(transitionContext(parcel({ originHubId: null }))).toEqual({
      sameHub: true,
      statusBeforeException: null,
    });
    expect(transitionContext(parcel({ status: 'EXCEPTION', statusBeforeException: 'IN_TRANSIT' }))).toEqual({
      sameHub: false,
      statusBeforeException: 'IN_TRANSIT',
    });
  });

  it('lets a one-hub parcel be released straight from the hub that received it', () => {
    expect(canRelease(parcel({ status: 'AT_SOURCE_HUB', originHubId: null }))).toBe(true);
    expect(canRelease(parcel({ status: 'AT_SOURCE_HUB' }))).toBe(false);
    expect(canRelease(parcel({ status: 'AT_DESTINATION_HUB' }))).toBe(true);
  });

  it('refuses a two-hub parcel the transit steps a one-hub parcel skips', () => {
    expect(canMove(parcel({ status: 'AT_SOURCE_HUB' }), 'IN_TRANSIT')).toBe(true);
    expect(canMove(parcel({ status: 'AT_SOURCE_HUB', originHubId: null }), 'IN_TRANSIT')).toBe(false);
  });

  it('refuses a release of a parcel that is already released', () => {
    expect(canRelease(parcel({ status: 'RELEASED' }))).toBe(false);
  });

  it('allows an inspection only while a hub has the parcel in its hands', () => {
    for (const status of PARCEL_STATUSES) {
      expect(canInspect(parcel({ status, statusBeforeException: 'AT_SOURCE_HUB' })), status).toBe(
        INSPECTABLE.includes(status),
      );
    }
  });
});

describe('the flag each action needs', () => {
  it('names one flag per custody action and leaves an incident report to any of them', () => {
    expect(FLAGS_FOR_ACTION.RECEIVE).toEqual(['canReceive']);
    expect(FLAGS_FOR_ACTION.INSPECT).toEqual(['canInspect']);
    expect(FLAGS_FOR_ACTION.DISPATCH).toEqual(['canReceive']);
    expect(FLAGS_FOR_ACTION.RELEASE).toEqual(['canRelease']);
    expect(FLAGS_FOR_ACTION.EXCEPTION).toEqual([]);
    expect(FLAGS_FOR_ACTION.EVIDENCE).toEqual(['canReceive', 'canInspect']);
  });

  it('never asks for a flag that is not a custody flag', () => {
    for (const flags of Object.values(FLAGS_FOR_ACTION)) {
      for (const flag of flags) expect(CUSTODY_FLAGS).toContain(flag);
    }
    // C23: there is no payout flag to ask for.
    expect(CUSTODY_FLAGS).not.toContain('canManagePayouts');
  });
});

describe('the hub a parcel finishes at', () => {
  it('is any destination arrival, and a one-hub parcel’s only hub', () => {
    expect(isFinalHub(parcel(), 'DESTINATION')).toBe(true);
    expect(isFinalHub(parcel(), 'SOURCE')).toBe(false);
    // A one-hub trade is received on the SOURCE leg and collected from that same hub, so the leg
    // alone cannot answer this — which is why the receipt carries the flag.
    expect(isFinalHub(parcel({ originHubId: null }), 'SOURCE')).toBe(true);
    expect(isFinalHub(parcel({ originHubId: DESTINATION }), 'SOURCE')).toBe(true);
  });
});

describe('which actions a closed hub still owes', () => {
  it('blocks new intake only, so a hub closed to drop-offs still takes its own deliveries', () => {
    expect(requiresOpenHub('RECEIVE', 'SOURCE')).toBe(true);
    expect(requiresOpenHub('RECEIVE', 'DESTINATION')).toBe(false);
    for (const action of ['INSPECT', 'DISPATCH', 'RELEASE', 'EXCEPTION', 'EVIDENCE'] as const) {
      expect(requiresOpenHub(action, 'SOURCE'), action).toBe(false);
    }
  });
});

describe('the seal verdict', () => {
  it('stops at anything but intact', () => {
    expect(sealRaisesException('INTACT')).toBe(false);
    expect(sealRaisesException('DAMAGED')).toBe(true);
    expect(sealRaisesException('TAMPERED')).toBe(true);
  });
});

describe('the four custody events (design §7.5)', () => {
  const base = {
    parcelId: '33333333-3333-4333-8333-333333333333',
    tradeId: '44444444-4444-4444-8444-444444444444',
    hubId: DESTINATION,
  };

  it('are named exactly as the design names them', () => {
    expect(parkParcelReceived.eventType).toBe('park.parcel.received');
    expect(parkParcelInspected.eventType).toBe('park.parcel.inspected');
    expect(parkParcelException.eventType).toBe('park.parcel.exception');
    expect(parkParcelReleased.eventType).toBe('park.parcel.released');
  });

  it('refuses a receipt that does not say which leg it was', () => {
    const payload = {
      ...base,
      receivedByUserId: ORIGIN,
      sealState: null,
      photoFileId: null,
      finalHub: false,
    };
    expect(parkParcelReceived.payload.safeParse({ ...payload, leg: 'SOURCE' }).success).toBe(true);
    expect(parkParcelReceived.payload.safeParse(payload).success).toBe(false);
    expect(parkParcelReceived.payload.safeParse({ ...payload, leg: 'MIDDLE' }).success).toBe(false);
  });

  it('refuses a receipt that leaves a consumer to guess whether collection happens here', () => {
    // F-062 and F-063 read this field. A receipt without it is a receipt nobody can act on.
    const payload = { ...base, receivedByUserId: ORIGIN, sealState: null, photoFileId: null, leg: 'SOURCE' };
    expect(parkParcelReceived.payload.safeParse(payload).success).toBe(false);
    expect(parkParcelReceived.payload.safeParse({ ...payload, finalHub: true }).success).toBe(true);
  });

  it('only ever raises an exception for a reason a custody action can produce', () => {
    // PIN_LOCKED was never published: a locked PIN opens a case without freezing the parcel.
    expect(parkParcelException.payload.shape.reason.options).toEqual(['SEAL', 'INCIDENT']);
  });

  it('carries everything the trade-side delivery signal needs, and no money', () => {
    const parsed = parkParcelReleased.payload.parse({
      ...base,
      releasedByUserId: ORIGIN,
      releasedAt: new Date().toISOString(),
    });
    expect(Object.keys(parsed).sort()).toEqual([
      'hubId',
      'parcelId',
      'releasedAt',
      'releasedByUserId',
      'tradeId',
    ]);
  });

  it('records the state an exception will resume to', () => {
    const payload = {
      ...base,
      reason: 'SEAL' as const,
      sealState: 'TAMPERED' as const,
      statusBefore: 'AT_DESTINATION_HUB' as const,
      caseId: null,
      note: 'Seal broken, contents loose',
      raisedByUserId: ORIGIN,
    };
    expect(parkParcelException.payload.safeParse(payload).success).toBe(true);
    expect(parkParcelException.payload.safeParse({ ...payload, statusBefore: 'NOWHERE' }).success).toBe(
      false,
    );
    // An empty note is a report nobody can act on.
    expect(parkParcelException.payload.safeParse({ ...payload, note: '' }).success).toBe(false);
  });

  it('keeps every custody payload free of a price, a fee or a payout (C23)', () => {
    const money = /price|amount|fee|payout|kobo|naira|balance/i;
    for (const event of [parkParcelReceived, parkParcelInspected, parkParcelException, parkParcelReleased]) {
      for (const key of Object.keys(event.payload.shape)) {
        expect(key, `${event.eventType}.${key}`).not.toMatch(money);
      }
    }
  });
});
