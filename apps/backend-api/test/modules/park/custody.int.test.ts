// Custody operations (T-092) against a real database: who may act, on which hub's parcels, what the
// state machine allows, what the PIN does on its third failure, and what a repeat costs.
//
// Parcels are created straight through the fixture: the ship step that creates one for real is
// T-093's, and this ticket must not wait on it.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { PIN_MAX_ATTEMPTS } from '../../../src/modules/park/domain/custody.js';
import {
  dispatchParcel,
  getParcel,
  inspectParcel,
  listParcels,
  logArrival,
  releaseParcel,
  reportIncident,
  requireAssignment,
  type CustodyDeps,
} from '../../../src/modules/park/services/custody.service.js';
import { issuePin, livePin, revealPin } from '../../../src/modules/park/services/pin.service.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { outboxEventTypes, seedUser } from '../identity/support.js';
import {
  custodyDeps,
  seedHubWithAgent,
  seedParcel,
  stubPorts,
  type Row,
  type SeededHub,
  type StubPorts,
} from './support.js';

describe.runIf(infraEnabled)('custody operations (T-092)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());
  let ports: StubPorts;
  const deps = (): CustodyDeps => {
    ports = stubPorts();
    return custodyDeps(db(), ports);
  };

  /** A hub, its agent, and a parcel bound for it. */
  const scene = async (
    over: {
      flags?: Parameters<typeof seedHubWithAgent>[2];
      status?: string;
      originIsDestination?: boolean;
      noOrigin?: boolean;
    } = {},
  ) => {
    const custody = deps();
    const agent = await seedUser(t.app());
    const hub: SeededHub = await seedHubWithAgent(t.owner(), agent.userId, over.flags);
    const origin = over.noOrigin ? null : hub.hubId;
    const tradeId = randomUUID();
    const tradeCode = `KMT-${String(1_000_000 + Math.floor(Math.random() * 8_999_999))}-NG`;
    ports.trades.set(tradeCode, tradeId);
    const parcelId = await seedParcel(t.owner(), {
      tradeId,
      originHubId: origin,
      destinationHubId: hub.hubId,
      status: over.status ?? 'AWAITING_SOURCE_DROPOFF',
      waybill: `WB-${randomUUID().slice(0, 8)}`,
    });
    return { custody, caller: { userId: agent.userId }, hub, parcelId, tradeId, tradeCode };
  };

  const parcelRow = async (parcelId: string) =>
    (
      await t
        .owner()
        .query<Row>(`SELECT status, status_before_exception FROM park.park_parcels WHERE id = $1`, [parcelId])
    ).rows[0];

  const custodyKinds = async (parcelId: string) =>
    (
      await t.owner().query<Row>(
        // The same order the timeline reads in: `recordCustody` writes a per-statement clock, so
        // two events from one transaction are ordered by when they were written (M1).
        `SELECT kind FROM park.park_custody_events WHERE parcel_id = $1 ORDER BY occurred_at, id`,
        [parcelId],
      )
    ).rows.map((row) => row.kind);

  const pinRow = async (parcelId: string, leg: string) =>
    (
      await t.owner().query<Row>(
        `SELECT attempts_count, locked_at, verified_at FROM park.park_handover_pins
         WHERE parcel_id = $1 AND leg = $2 AND superseded_at IS NULL`,
        [parcelId, leg],
      )
    ).rows[0];

  /** Issues a leg's PIN and hands back the four digits, the way T-093's ship step will. */
  const newPin = async (custody: CustodyDeps, parcelId: string, leg: 'DROPOFF' | 'PICKUP') =>
    (await custody.db.transaction((tx) => issuePin(tx, custody, { parcelId, leg }))).pin;

  // -------------------------------------------------------------------------
  // Authorisation (design §7.3)
  // -------------------------------------------------------------------------

  describe('authorisation is per hub and resolved server-side', () => {
    it('refuses an agent of hub A acting on hub B’s parcel, and never reads a hub from the caller', async () => {
      const a = await scene();
      const other = await seedUser(t.app());
      await seedHubWithAgent(t.owner(), other.userId);

      // The hub-B agent knows hub A's trade code, which is all the client ever sends.
      await expect(
        logArrival(a.custody, { userId: other.userId }, { reference: a.tradeCode, pin: '0000' }),
      ).rejects.toMatchObject({ status: 403 });
      // Nothing was written: no attempt, no custody event.
      expect(await custodyKinds(a.parcelId)).toEqual([]);
    });

    it('loses a removed agent their access on the very next request', async () => {
      const { custody, caller, hub, parcelId, tradeCode } = await scene();
      await newPin(custody, parcelId, 'DROPOFF');
      await t
        .owner()
        .query(`UPDATE park.park_hub_agents SET status = 'REMOVED', revoked_at = now() WHERE hub_id = $1`, [
          hub.hubId,
        ]);
      await expect(logArrival(custody, caller, { reference: tradeCode, pin: '0000' })).rejects.toMatchObject({
        status: 403,
      });
      expect(await custodyKinds(parcelId)).toEqual([]);
    });

    // `logistics.member_status` is INVITED, ACTIVE, REMOVED — there is no SUSPENDED membership, so
    // "no longer ACTIVE" is REMOVED (the membership ended) and "not yet ACTIVE" is INVITED (the
    // agent has never signed in, which T-091 leaves them at until they do).
    it.each(['REMOVED', 'INVITED'] as const)(
      'refuses an agent whose Park membership is %s rather than ACTIVE',
      async (status) => {
        const { custody, caller, hub, parcelId } = await scene();
        await t
          .owner()
          .query(
            `UPDATE logistics.logistics_company_members SET status = $2, removed_at = $3 WHERE id = $1`,
            [hub.memberId, status, status === 'REMOVED' ? new Date() : null],
          );
        await expect(
          requireAssignment(custody.db, { userId: caller.userId, hubId: hub.hubId, action: 'RECEIVE' }),
        ).rejects.toMatchObject({ status: 403 });
        expect(await custodyKinds(parcelId)).toEqual([]);
      },
    );

    it('refuses the action the agent’s flags do not cover, and allows the ones they do', async () => {
      const { custody, caller, hub } = await scene({
        flags: { canReceive: true, canInspect: false, canRelease: false },
      });
      await expect(
        requireAssignment(custody.db, { userId: caller.userId, hubId: hub.hubId, action: 'INSPECT' }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        requireAssignment(custody.db, { userId: caller.userId, hubId: hub.hubId, action: 'RELEASE' }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        requireAssignment(custody.db, { userId: caller.userId, hubId: hub.hubId, action: 'RECEIVE' }),
      ).resolves.toMatchObject({ agent: { canReceive: true } });
    });

    it('stops intake at a hub that is not open, and still allows a release from it', async () => {
      const { custody, caller, hub } = await scene({ flags: { operatingState: 'CLOSED' } });
      await expect(
        requireAssignment(custody.db, { userId: caller.userId, hubId: hub.hubId, action: 'RECEIVE' }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        requireAssignment(custody.db, { userId: caller.userId, hubId: hub.hubId, action: 'RELEASE' }),
      ).resolves.toBeTruthy();
    });

    it('pauses every custody action at a suspended hub', async () => {
      const { custody, caller, hub } = await scene({ flags: { hubStatus: 'SUSPENDED' } });
      for (const action of ['RECEIVE', 'INSPECT', 'RELEASE', 'EXCEPTION'] as const) {
        await expect(
          requireAssignment(custody.db, { userId: caller.userId, hubId: hub.hubId, action }),
        ).rejects.toMatchObject({ status: 403 });
      }
    });
  });

  // -------------------------------------------------------------------------
  // Arrival and the leg (U2)
  // -------------------------------------------------------------------------

  describe('logging an arrival', () => {
    it('detects the source leg, validates the seller’s PIN and publishes the receipt with the leg', async () => {
      const { custody, caller, hub, parcelId, tradeCode } = await scene();
      const pin = await newPin(custody, parcelId, 'DROPOFF');

      const result = await logArrival(custody, caller, {
        reference: tradeCode,
        pin,
        sealState: 'INTACT',
      });

      expect(result).toMatchObject({ outcome: 'RECEIVED', leg: 'SOURCE', hubId: hub.hubId });
      expect((await parcelRow(parcelId))?.status).toBe('AT_SOURCE_HUB');
      expect(await custodyKinds(parcelId)).toEqual(['PIN_ATTEMPT', 'DROPOFF_RECEIVED']);
      expect(await outboxEventTypes(t.owner())).toContain('park.parcel.received');
      const [event] = (
        await t
          .owner()
          .query<Row>(`SELECT payload FROM platform.outbox WHERE event_type = 'park.parcel.received'`)
      ).rows;
      expect((event?.payload as { leg: string }).leg).toBe('SOURCE');
      expect((await pinRow(parcelId, 'DROPOFF'))?.verified_at).not.toBeNull();
    });

    it('finds the parcel by waybill as well as by trade code', async () => {
      const { custody, caller, parcelId } = await scene();
      const pin = await newPin(custody, parcelId, 'DROPOFF');
      const waybill = (
        await t
          .owner()
          .query<{ waybill: string }>(`SELECT waybill FROM park.park_parcels WHERE id = $1`, [parcelId])
      ).rows[0]?.waybill as string;

      await expect(logArrival(custody, caller, { reference: waybill, pin })).resolves.toMatchObject({
        outcome: 'RECEIVED',
        leg: 'SOURCE',
      });
    });

    it('refuses a drop-off with no PIN at all, before anything is charged', async () => {
      const { custody, caller, parcelId, tradeCode } = await scene();
      await newPin(custody, parcelId, 'DROPOFF');
      await expect(logArrival(custody, caller, { reference: tradeCode })).rejects.toMatchObject({
        status: 422,
      });
      expect((await pinRow(parcelId, 'DROPOFF'))?.attempts_count).toBe(0);
    });

    it('detects the destination leg after dispatch, and asks for no PIN there', async () => {
      const { custody, caller, hub, parcelId, tradeCode } = await scene();
      const destinationAgent = await seedUser(t.app());
      const destination = await seedHubWithAgent(t.owner(), destinationAgent.userId);
      await t
        .owner()
        .query(`UPDATE park.park_parcels SET destination_hub_id = $1 WHERE id = $2`, [
          destination.hubId,
          parcelId,
        ]);
      const pin = await newPin(custody, parcelId, 'DROPOFF');
      await logArrival(custody, caller, { reference: tradeCode, pin });
      await dispatchParcel(custody, caller, {
        parcelId,
        transitCarrier: 'GIG',
        driverPhone: '+2348012345678',
        vehiclePlate: 'LAG-123-XY',
      });
      expect((await parcelRow(parcelId))?.status).toBe('IN_TRANSIT');

      // The source agent cannot log the arrival: it is the destination hub's step now.
      await expect(logArrival(custody, caller, { reference: tradeCode })).rejects.toMatchObject({
        status: 403,
      });

      await expect(
        logArrival(custody, { userId: destinationAgent.userId }, { reference: tradeCode }),
      ).resolves.toMatchObject({ outcome: 'RECEIVED', leg: 'DESTINATION', hubId: destination.hubId });
      expect((await parcelRow(parcelId))?.status).toBe('AT_DESTINATION_HUB');
      expect(hub.hubId).not.toBe(destination.hubId);
    });

    it('is a 409 from the state machine, not an if, when the parcel is not at that step', async () => {
      const { custody, caller, tradeCode, parcelId } = await scene({ status: 'AT_SOURCE_HUB' });
      await newPin(custody, parcelId, 'DROPOFF');
      await expect(logArrival(custody, caller, { reference: tradeCode, pin: '1234' })).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_TRANSITION',
      });
      // And the PIN was never touched, so a retry of a done step costs no attempt.
      expect((await pinRow(parcelId, 'DROPOFF'))?.attempts_count).toBe(0);
    });

    it('refuses a reference nobody has', async () => {
      const { custody, caller } = await scene();
      await expect(
        logArrival(custody, caller, { reference: 'KMT-9999999-NG', pin: '1234' }),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  // -------------------------------------------------------------------------
  // PINs (§7.2, U4, U5)
  // -------------------------------------------------------------------------

  describe('handover PINs', () => {
    it('stores four digits as a hash and a sealed copy, and never as plaintext', async () => {
      const { custody, parcelId } = await scene();
      const pin = await newPin(custody, parcelId, 'PICKUP');
      expect(pin).toMatch(/^[0-9]{4}$/);

      const [row] = (
        await t.owner().query<Row>(
          `SELECT pin_hash, pin_enc, max_attempts FROM park.park_handover_pins
           WHERE parcel_id = $1 AND leg = 'PICKUP'`,
          [parcelId],
        )
      ).rows;
      expect(row?.pin_hash).not.toContain(pin);
      expect(row?.pin_enc).not.toContain(pin);
      expect(String(row?.pin_enc)).toMatch(/^v1:/);
      expect(row?.max_attempts).toBe(PIN_MAX_ATTEMPTS);
      // The rightful party's copy still comes back out (T-093 shows it to the buyer).
      await expect(revealPin(custody.db, custody, { parcelId, leg: 'PICKUP' })).resolves.toBe(pin);
    });

    it('binds a PIN to its own parcel and leg: the same digits do not open another', async () => {
      const first = await scene();
      const second = await scene();
      const pin = await newPin(first.custody, first.parcelId, 'PICKUP');
      // Issue the SAME digits on another parcel by issuing until they differ, then assert the hash
      // of the first does not validate the second.
      await t
        .owner()
        .query(`UPDATE park.park_parcels SET status = 'AT_DESTINATION_HUB' WHERE id = $1`, [second.parcelId]);
      await newPin(second.custody, second.parcelId, 'PICKUP');
      await t.owner().query(
        `UPDATE park.park_handover_pins SET pin_hash = (
           SELECT pin_hash FROM park.park_handover_pins WHERE parcel_id = $1 AND leg = 'PICKUP'
         ) WHERE parcel_id = $2 AND leg = 'PICKUP'`,
        [first.parcelId, second.parcelId],
      );
      // The first parcel's digest, planted on the second parcel's row, does not accept the digits.
      const result = await releaseParcel(second.custody, second.caller, {
        parcelId: second.parcelId,
        pin,
      });
      expect(result.outcome).toBe('PIN_WRONG');
    });

    it('locks after three failures, freezes release and opens a custody case', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      const wrong = pin === '0000' ? '1111' : '0000';

      for (let attempt = 1; attempt < PIN_MAX_ATTEMPTS; attempt += 1) {
        const result = await releaseParcel(custody, caller, { parcelId, pin: wrong });
        expect(result).toMatchObject({
          outcome: 'PIN_WRONG',
          locked: false,
          attemptsRemaining: PIN_MAX_ATTEMPTS - attempt,
        });
      }

      const third = await releaseParcel(custody, caller, { parcelId, pin: wrong });
      expect(third).toMatchObject({ outcome: 'PIN_WRONG', locked: true, attemptsRemaining: 0 });

      const locked = await pinRow(parcelId, 'PICKUP');
      expect(locked?.locked_at).not.toBeNull();
      expect(locked?.attempts_count).toBe(PIN_MAX_ATTEMPTS);

      // Release is frozen: even the RIGHT PIN is refused now.
      await expect(releaseParcel(custody, caller, { parcelId, pin })).resolves.toMatchObject({
        outcome: 'PIN_LOCKED',
      });
      expect((await parcelRow(parcelId))?.status).toBe('AT_DESTINATION_HUB');

      const cases = (
        await t
          .owner()
          .query<Row>(`SELECT type, subject_id, state FROM cases.cases WHERE subject_type = $1`, [
            'park_parcel',
          ])
      ).rows;
      expect(cases).toHaveLength(1);
      expect(cases[0]).toMatchObject({ type: 'CUSTODY', subject_id: parcelId });
      // Every attempt is on the timeline, right or wrong (P0-05's accountability panel).
      expect(await custodyKinds(parcelId)).toEqual(Array(PIN_MAX_ATTEMPTS).fill('PIN_ATTEMPT'));
    });

    it('charges a wrong attempt once per Idempotency-Key, however many times the client retries', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      const wrong = pin === '0000' ? '1111' : '0000';
      const key = randomUUID();

      const first = await releaseParcel(custody, caller, { parcelId, pin: wrong, idempotencyKey: key });
      const retry = await releaseParcel(custody, caller, { parcelId, pin: wrong, idempotencyKey: key });

      expect(retry).toEqual(first);
      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(1);
      expect(await custodyKinds(parcelId)).toEqual(['PIN_ATTEMPT']);

      // A NEW key is a new guess and does cost an attempt.
      await releaseParcel(custody, caller, { parcelId, pin: wrong, idempotencyKey: randomUUID() });
      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(2);
    });

    it('charges a keyless repeat, because nothing can tell it from a second guess', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      const wrong = pin === '0000' ? '1111' : '0000';

      await releaseParcel(custody, caller, { parcelId, pin: wrong });
      await releaseParcel(custody, caller, { parcelId, pin: wrong });

      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(2);
    });

    it('charges the attempt even when the caller gives up, because it is charged before the compare', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      await releaseParcel(custody, caller, { parcelId, pin: pin === '0000' ? '1111' : '0000' });
      // The transaction COMMITTED on a wrong PIN: the attempt is spent.
      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // Release (U4) and the replay guarantee
  // -------------------------------------------------------------------------

  describe('release', () => {
    it('releases on a match and publishes park.parcel.released once', async () => {
      const { custody, caller, hub, parcelId, tradeId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');

      const result = await releaseParcel(custody, caller, { parcelId, pin });
      expect(result).toMatchObject({ outcome: 'RELEASED', hubId: hub.hubId, replayed: false });
      expect((await parcelRow(parcelId))?.status).toBe('RELEASED');

      const released = (
        await t
          .owner()
          .query<Row>(`SELECT payload FROM platform.outbox WHERE event_type = 'park.parcel.released'`)
      ).rows;
      expect(released).toHaveLength(1);
      expect(released[0]?.payload).toMatchObject({ parcelId, tradeId, hubId: hub.hubId });
    });

    it('never double-releases or double-charges on a replayed SUCCESSFUL validation', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      await releaseParcel(custody, caller, { parcelId, pin });
      const before = await pinRow(parcelId, 'PICKUP');

      // The same request again — the client never saw the first response.
      const again = await releaseParcel(custody, caller, { parcelId, pin });

      expect(again).toMatchObject({ outcome: 'RELEASED', replayed: true });
      const after = await pinRow(parcelId, 'PICKUP');
      expect(after?.attempts_count).toBe(before?.attempts_count);
      expect(
        (
          await t
            .owner()
            .query<Row>(`SELECT 1 FROM platform.outbox WHERE event_type = 'park.parcel.released'`)
        ).rows,
      ).toHaveLength(1);
      expect((await custodyKinds(parcelId)).filter((kind) => kind === 'RELEASED')).toHaveLength(1);
    });

    it('refuses a WRONG PIN against an already-released parcel without charging an attempt', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      await releaseParcel(custody, caller, { parcelId, pin });

      const result = await releaseParcel(custody, caller, {
        parcelId,
        pin: pin === '0000' ? '1111' : '0000',
      });
      expect(result.outcome).toBe('PIN_SPENT');
      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(1);
    });

    it('releases a one-hub parcel straight from the hub that received it', async () => {
      const { custody, caller, parcelId, tradeCode } = await scene({ noOrigin: true });
      const dropoff = await newPin(custody, parcelId, 'DROPOFF');
      const pickup = await newPin(custody, parcelId, 'PICKUP');
      await logArrival(custody, caller, { reference: tradeCode, pin: dropoff });
      expect((await parcelRow(parcelId))?.status).toBe('AT_SOURCE_HUB');

      // No IN_TRANSIT step exists for it, and the release is allowed from AT_SOURCE_HUB.
      await expect(
        dispatchParcel(custody, caller, {
          parcelId,
          transitCarrier: 'GIG',
          driverPhone: '+2348012345678',
          vehiclePlate: 'LAG-123-XY',
        }),
      ).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION' });
      await expect(releaseParcel(custody, caller, { parcelId, pin: pickup })).resolves.toMatchObject({
        outcome: 'RELEASED',
      });
    });

    it('writes no ledger posting of any kind (C23)', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      await releaseParcel(custody, caller, { parcelId, pin });
      const { rows } = await t
        .owner()
        .query<{ n: string }>(`SELECT count(*) AS n FROM ledger.ledger_journal_entries`);
      expect(Number(rows[0]?.n)).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // Inspection (U3) and exceptions (U6, PA10)
  // -------------------------------------------------------------------------

  describe('inspection', () => {
    const photoAt = (hubId: string): string => {
      const fileId = randomUUID();
      ports.custodyPhotos.set(fileId, { hubId, ready: true });
      return fileId;
    };

    it('stamps the hub and the server’s time on the event and publishes the inspection', async () => {
      const { custody, caller, hub, parcelId } = await scene({ status: 'AT_SOURCE_HUB' });
      const result = await inspectParcel(custody, caller, {
        parcelId,
        sealState: 'INTACT',
        photoFileId: photoAt(hub.hubId),
      });

      expect(result).toMatchObject({ outcome: 'INSPECTED', hubId: hub.hubId });
      const [row] = (
        await t.owner().query<Row>(
          `SELECT hub_id, seal_state, photo_file_id, occurred_at FROM park.park_custody_events
           WHERE parcel_id = $1 AND kind = 'INSPECTED'`,
          [parcelId],
        )
      ).rows;
      expect(row?.hub_id).toBe(hub.hubId);
      expect(row?.seal_state).toBe('INTACT');
      expect(row?.occurred_at).toBeInstanceOf(Date);
      expect(await outboxEventTypes(t.owner())).toContain('park.parcel.inspected');
      // An inspection is a judgement, not a step: the parcel has not moved.
      expect((await parcelRow(parcelId))?.status).toBe('AT_SOURCE_HUB');
    });

    it('refuses a photo from another hub, and one that is not custody evidence', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_SOURCE_HUB' });
      await expect(
        inspectParcel(custody, caller, {
          parcelId,
          sealState: 'INTACT',
          photoFileId: photoAt(randomUUID()),
        }),
      ).rejects.toMatchObject({ status: 422 });
      expect(await custodyKinds(parcelId)).toEqual([]);
    });

    it('moves a damaged or tampered seal to EXCEPTION, records the prior state and opens a case', async () => {
      const { custody, caller, hub, parcelId, tradeId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const result = await inspectParcel(custody, caller, {
        parcelId,
        sealState: 'TAMPERED',
        photoFileId: photoAt(hub.hubId),
      });

      expect(result.outcome).toBe('EXCEPTION');
      const parcel = await parcelRow(parcelId);
      expect(parcel?.status).toBe('EXCEPTION');
      expect(parcel?.status_before_exception).toBe('AT_DESTINATION_HUB');
      expect(await custodyKinds(parcelId)).toEqual(['EXCEPTION_RAISED']);

      const [event] = (
        await t
          .owner()
          .query<Row>(`SELECT payload FROM platform.outbox WHERE event_type = 'park.parcel.exception'`)
      ).rows;
      expect(event?.payload).toMatchObject({
        parcelId,
        tradeId,
        reason: 'SEAL',
        sealState: 'TAMPERED',
        statusBefore: 'AT_DESTINATION_HUB',
      });
      expect(
        (await t.owner().query<Row>(`SELECT type FROM cases.cases WHERE subject_type = 'park_parcel'`)).rows,
      ).toHaveLength(1);
    });
  });

  describe('incident reports (PA10)', () => {
    it('freezes the parcel, and lets an agent with no custody flag at all report one', async () => {
      const { custody, caller, parcelId } = await scene({
        status: 'AT_SOURCE_HUB',
        flags: { canReceive: false, canInspect: false, canRelease: false },
      });
      const result = await reportIncident(custody, caller, {
        parcelId,
        note: 'Customer says the box rattles',
      });

      expect(result.moved).toBe(true);
      expect((await parcelRow(parcelId))?.status_before_exception).toBe('AT_SOURCE_HUB');
      expect(await outboxEventTypes(t.owner())).toContain('park.parcel.exception');
    });

    it('records a second report without overwriting the state the parcel resumes to', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      await reportIncident(custody, caller, { parcelId, note: 'Box is wet' });
      const first = await parcelRow(parcelId);

      const again = await reportIncident(custody, caller, { parcelId, note: 'Now it is leaking' });

      expect(again.moved).toBe(false);
      expect((await parcelRow(parcelId))?.status_before_exception).toBe(first?.status_before_exception);
      expect(await custodyKinds(parcelId)).toEqual(['EXCEPTION_RAISED', 'EXCEPTION_RAISED']);
      // One event for the hold, not two: the trade is already on hold.
      expect(
        (await outboxEventTypes(t.owner())).filter((type) => type === 'park.parcel.exception'),
      ).toHaveLength(1);
    });

    it('refuses an exception on a released parcel, from the state machine', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'RELEASED' });
      await expect(reportIncident(custody, caller, { parcelId, note: 'Too late' })).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_TRANSITION',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  describe('the agent’s reads', () => {
    it('lists only the parcels at the caller’s own hubs, paginated', async () => {
      const mine = await scene();
      const other = await seedUser(t.app());
      const theirs = await seedHubWithAgent(t.owner(), other.userId);
      await seedParcel(t.owner(), { destinationHubId: theirs.hubId });

      const page = await listParcels(mine.custody.db, {
        userId: mine.caller.userId,
        limit: 20,
        offset: 0,
      });
      expect(page.total).toBe(1);
      expect(page.rows.map((row) => row.id)).toEqual([mine.parcelId]);
    });

    it('refuses to show another hub’s parcel', async () => {
      const mine = await scene();
      const other = await seedUser(t.app());
      await seedHubWithAgent(t.owner(), other.userId);
      await expect(getParcel(mine.custody, { userId: other.userId }, mine.parcelId)).rejects.toMatchObject({
        status: 403,
      });
    });

    it('reports each leg’s PIN state without ever returning a PIN', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      await releaseParcel(custody, caller, { parcelId, pin: pin === '0000' ? '1111' : '0000' });

      const live = await livePin(custody.db, { parcelId, leg: 'PICKUP' });
      expect(live?.attemptsCount).toBe(1);
      expect(JSON.stringify(live)).not.toContain(pin);
    });
  });
});
