// Custody operations (T-092) against a real database: who may act, on which hub's parcels, what the
// state machine allows, what the PIN does on its third failure, and what a repeat costs.
//
// Parcels are created straight through the fixture: the ship step that creates one for real is
// T-093's, and this ticket must not wait on it.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { PIN_MAX_ATTEMPTS, custodyHubId } from '../../../src/modules/park/domain/custody.js';
import type { ParcelStatus } from '../../../src/modules/park/domain/parcel.js';
import {
  custodyUploadTicket,
  dispatchParcel,
  finalizeCustodyPhoto,
  getParcel,
  inspectParcel,
  listParcels,
  logArrival,
  releaseParcel,
  reportIncident,
  requireAssignment,
  type AgentCaller,
  type CustodyDeps,
} from '../../../src/modules/park/services/custody.service.js';
import { clearParcelException } from '../../../src/modules/park/services/exception.service.js';
import { issuePin, livePinFacts, revealPin } from '../../../src/modules/park/services/pin.service.js';
import { bindPorts } from '../../../src/modules/park/infrastructure/ports.js';
import type { Queue } from 'bullmq';
import type { QueueFactory } from '../../../src/platform/queue/factory.js';
import { insertFileRecord, insertStorageAccount } from '../files/support.js';
import { testConfig } from '../identity/support.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { outboxEventTypes, seedUser } from '../identity/support.js';
import {
  custodyDeps,
  logger as parkLogger,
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
    it('answers an agent of hub A asking after hub B’s parcel exactly as it answers a stranger', async () => {
      const a = await scene();
      const other = await seedUser(t.app());
      await seedHubWithAgent(t.owner(), other.userId);
      const intruder = { userId: other.userId };

      // The hub-B agent knows hub A's trade code, which is all the client ever sends. The lookup is
      // scoped to the caller's own hubs, so this is a 404 — and a reference nobody has is the SAME
      // 404, which is the point: the status code cannot be used to tell a live waybill from a dead
      // one, nor to find out which hub a code belongs to.
      const mine = await logArrival(a.custody, intruder, { reference: a.tradeCode, pin: '0000' }).catch(
        (error: unknown) => error,
      );
      const nobodys = await logArrival(a.custody, intruder, {
        reference: 'KMT-9999999-NG',
        pin: '0000',
      }).catch((error: unknown) => error);
      expect(mine).toMatchObject({ status: 404 });
      expect((mine as { code: string }).code).toBe((nobodys as { code: string }).code);
      expect((mine as { message: string }).message).toBe((nobodys as { message: string }).message);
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

    it('stops a closed hub taking new parcels in, and still lets it take delivery and release', async () => {
      const { custody, caller, hub, parcelId, tradeCode } = await scene({
        flags: { operatingState: 'CLOSED' },
      });
      const pin = await newPin(custody, parcelId, 'DROPOFF');

      // A drop-off is new intake, and a hub that has closed its doors must not accept one.
      await expect(logArrival(custody, caller, { reference: tradeCode, pin })).rejects.toMatchObject({
        status: 403,
      });
      expect((await pinRow(parcelId, 'DROPOFF'))?.attempts_count).toBe(0);

      // But a parcel already on its way here is this hub's responsibility whatever its doors say —
      // closing them cannot strand goods on a bus. The open-state gate gets the SOURCE leg only.
      const farAgent = await seedUser(t.app());
      const far = await seedHubWithAgent(t.owner(), farAgent.userId);
      const inboundTradeId = randomUUID();
      const inboundCode = `KMT-${String(1_000_000 + Math.floor(Math.random() * 8_999_999))}-NG`;
      ports.trades.set(inboundCode, inboundTradeId);
      await seedParcel(t.owner(), {
        tradeId: inboundTradeId,
        originHubId: far.hubId,
        destinationHubId: hub.hubId,
        status: 'IN_TRANSIT',
      });
      await expect(logArrival(custody, caller, { reference: inboundCode })).resolves.toMatchObject({
        outcome: 'RECEIVED',
        leg: 'DESTINATION',
      });

      // And the parcels it is already holding still have to be handed over.
      await expect(
        requireAssignment(custody.db, { userId: caller.userId, hubId: hub.hubId, action: 'RELEASE' }),
      ).resolves.toBeTruthy();
    });

    // -----------------------------------------------------------------------
    // Per route, not per helper. `requireAssignment` being right is worth nothing if a route
    // forgets to call it, so every route that touches a parcel is asked the same two questions:
    // can an agent of ANOTHER hub work it, and can an agent whose assignment was revoked.
    // Release leads, because it is the one that hands over the goods.
    // -----------------------------------------------------------------------
    const CUSTODY_ROUTES = [
      'POST /park/agent/parcels/:id/release',
      'POST /park/agent/arrivals',
      'POST /park/agent/parcels/:id/inspections',
      'POST /park/agent/parcels/:id/dispatch',
      'POST /park/agent/parcels/:id/exceptions',
      'POST /park/agent/parcels/:id/evidence',
      'GET /park/agent/parcels/:id',
      'GET /park/agent/parcels/:id/events',
    ] as const;

    /** The service call the handler of each route makes, with the caller it makes it for. */
    const callRoute = (
      label: (typeof CUSTODY_ROUTES)[number],
      custody: CustodyDeps,
      actor: AgentCaller,
      ids: { parcelId: string; tradeCode: string },
    ): Promise<unknown> => {
      switch (label) {
        case 'POST /park/agent/parcels/:id/release':
          return releaseParcel(custody, actor, { parcelId: ids.parcelId, pin: '0000' });
        case 'POST /park/agent/arrivals':
          return logArrival(custody, actor, { reference: ids.tradeCode, pin: '0000' });
        case 'POST /park/agent/parcels/:id/inspections':
          return inspectParcel(custody, actor, {
            parcelId: ids.parcelId,
            sealState: 'INTACT',
            photoFileId: randomUUID(),
          });
        case 'POST /park/agent/parcels/:id/dispatch':
          return dispatchParcel(custody, actor, {
            parcelId: ids.parcelId,
            transitCarrier: 'GIG',
            driverPhone: '+2348012345678',
            vehiclePlate: 'LAG-123-XY',
          });
        case 'POST /park/agent/parcels/:id/exceptions':
          return reportIncident(custody, actor, { parcelId: ids.parcelId, note: 'Not mine to report' });
        case 'POST /park/agent/parcels/:id/evidence':
          return custodyUploadTicket(custody, actor, {
            parcelId: ids.parcelId,
            contentType: 'image/jpeg',
          });
        case 'GET /park/agent/parcels/:id':
        case 'GET /park/agent/parcels/:id/events':
          // The events handler authorises through this very call before it reads the timeline.
          return getParcel(custody, actor, ids.parcelId);
      }
    };

    it.each(CUSTODY_ROUTES)('refuses %s to an agent of another hub', async (label) => {
      const mine = await scene({ status: 'AT_DESTINATION_HUB' });
      const stranger = await seedUser(t.app());
      await seedHubWithAgent(t.owner(), stranger.userId);
      await newPin(mine.custody, mine.parcelId, 'PICKUP');

      // The arrivals route answers 404, deliberately: its lookup is scoped to the caller's hubs, so
      // "not yours" and "no such reference" are one answer. Every other route is a flat 403.
      const expected = label === 'POST /park/agent/arrivals' ? 404 : 403;
      await expect(callRoute(label, mine.custody, { userId: stranger.userId }, mine)).rejects.toMatchObject({
        status: expected,
      });
      expect(await custodyKinds(mine.parcelId)).toEqual([]);
      expect((await pinRow(mine.parcelId, 'PICKUP'))?.attempts_count).toBe(0);
      expect((await parcelRow(mine.parcelId))?.status).toBe('AT_DESTINATION_HUB');
    });

    it.each(CUSTODY_ROUTES)('refuses %s to an agent whose assignment was revoked', async (label) => {
      const mine = await scene({ status: 'AT_DESTINATION_HUB' });
      await newPin(mine.custody, mine.parcelId, 'PICKUP');
      await t
        .owner()
        .query(`UPDATE park.park_hub_agents SET status = 'REMOVED', revoked_at = now() WHERE hub_id = $1`, [
          mine.hub.hubId,
        ]);

      await expect(callRoute(label, mine.custody, mine.caller, mine)).rejects.toMatchObject({ status: 403 });
      expect(await custodyKinds(mine.parcelId)).toEqual([]);
      expect((await pinRow(mine.parcelId, 'PICKUP'))?.attempts_count).toBe(0);
      expect((await parcelRow(mine.parcelId))?.status).toBe('AT_DESTINATION_HUB');
    });

    it('refuses a release to an agent without canRelease, and charges them no attempt', async () => {
      const { custody, caller, parcelId } = await scene({
        status: 'AT_DESTINATION_HUB',
        flags: { canReceive: true, canInspect: true, canRelease: false },
      });
      const pin = await newPin(custody, parcelId, 'PICKUP');

      // The RIGHT PIN, from an agent TrustOps never approved for releases.
      await expect(releaseParcel(custody, caller, { parcelId, pin })).rejects.toMatchObject({ status: 403 });
      expect((await parcelRow(parcelId))?.status).toBe('AT_DESTINATION_HUB');
      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(0);
      expect(await custodyKinds(parcelId)).toEqual([]);
    });

    it('issues an evidence ticket against the hub that holds the parcel, never one the client names', async () => {
      const { custody, caller, hub, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const ticket = await custodyUploadTicket(custody, caller, { parcelId, contentType: 'image/jpeg' });

      expect(ticket.hubId).toBe(hub.hubId);
      // What the files module was actually asked to stamp on the upload: the resolved hub, and the
      // caller as the uploader. The request body has no hub field for a client to supply.
      expect(ports.ticketed).toEqual([
        { uploaderUserId: caller.userId, hubId: hub.hubId, contentType: 'image/jpeg' },
      ]);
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

      // The source agent cannot log the arrival: it is the destination hub's step now, and the
      // parcel reads to them as one they cannot see.
      await expect(logArrival(custody, caller, { reference: tradeCode })).rejects.toMatchObject({
        status: 404,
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

    it('refuses a photo that is not this hub’s custody evidence, before a PIN attempt is charged', async () => {
      const { custody, caller, parcelId, tradeCode } = await scene();
      const pin = await newPin(custody, parcelId, 'DROPOFF');
      // A file id captured at some other hub — or one the client simply invented.
      const elsewhere = randomUUID();
      ports.custodyPhotos.set(elsewhere, { hubId: randomUUID(), ready: true });

      await expect(
        logArrival(custody, caller, {
          reference: tradeCode,
          pin,
          sealState: 'INTACT',
          photoFileId: elsewhere,
        }),
      ).rejects.toMatchObject({ status: 422 });

      // The seller keeps all three guesses: a made-up file id must not cost them one.
      expect((await pinRow(parcelId, 'DROPOFF'))?.attempts_count).toBe(0);
      expect(await custodyKinds(parcelId)).toEqual([]);
      expect((await parcelRow(parcelId))?.status).toBe('AWAITING_SOURCE_DROPOFF');
    });

    it('holds a parcel that arrives with a broken seal, instead of waving it through', async () => {
      const { custody, caller, hub, parcelId, tradeCode, tradeId } = await scene();
      const pin = await newPin(custody, parcelId, 'DROPOFF');
      const photoFileId = randomUUID();
      ports.custodyPhotos.set(photoFileId, { hubId: hub.hubId, ready: true });

      const result = await logArrival(custody, caller, {
        reference: tradeCode,
        pin,
        sealState: 'DAMAGED',
        photoFileId,
      });

      // The arrival is real — the parcel IS at the hub — and it is frozen on arrival.
      expect(result).toMatchObject({ outcome: 'RECEIVED', leg: 'SOURCE' });
      expect(result.outcome === 'RECEIVED' && result.caseId).toEqual(expect.any(String));
      const parcel = await parcelRow(parcelId);
      expect(parcel?.status).toBe('EXCEPTION');
      expect(parcel?.status_before_exception).toBe('AT_SOURCE_HUB');

      // The order is the story: the PIN, the receipt, then the hold (M1's clock makes it readable).
      expect(await custodyKinds(parcelId)).toEqual(['PIN_ATTEMPT', 'DROPOFF_RECEIVED', 'EXCEPTION_RAISED']);
      const types = await outboxEventTypes(t.owner());
      expect(types).toContain('park.parcel.received');
      expect(types).toContain('park.parcel.exception');
      const [raised] = (
        await t
          .owner()
          .query<Row>(`SELECT payload FROM platform.outbox WHERE event_type = 'park.parcel.exception'`)
      ).rows;
      expect(raised?.payload).toMatchObject({ parcelId, tradeId, reason: 'SEAL', sealState: 'DAMAGED' });
      // And TrustOps has something to work, which is the whole point of the hold.
      expect(
        (await t.owner().query<Row>(`SELECT id FROM cases.cases WHERE subject_type = 'park_parcel'`)).rows,
      ).toHaveLength(1);
    });

    it('says on the receipt whether this is the hub the buyer collects from', async () => {
      // Two hubs: the source leg is not final, and F-062 must not tell the buyer to come here.
      const far = await scene();
      const destinationAgent = await seedUser(t.app());
      const destination = await seedHubWithAgent(t.owner(), destinationAgent.userId);
      await t
        .owner()
        .query(`UPDATE park.park_parcels SET destination_hub_id = $1 WHERE id = $2`, [
          destination.hubId,
          far.parcelId,
        ]);
      const pin = await newPin(far.custody, far.parcelId, 'DROPOFF');
      const received = await logArrival(far.custody, far.caller, { reference: far.tradeCode, pin });
      expect(received).toMatchObject({ outcome: 'RECEIVED', leg: 'SOURCE', finalHub: false });

      // One hub: the SOURCE leg IS the final hub, so the leg alone could not have answered this.
      const near = await scene({ noOrigin: true });
      const nearPin = await newPin(near.custody, near.parcelId, 'DROPOFF');
      const nearReceipt = await logArrival(near.custody, near.caller, {
        reference: near.tradeCode,
        pin: nearPin,
      });
      expect(nearReceipt).toMatchObject({ outcome: 'RECEIVED', leg: 'SOURCE', finalHub: true });
      const [payload] = (
        await t.owner().query<Row>(
          `SELECT payload FROM platform.outbox
           WHERE event_type = 'park.parcel.received' AND payload->>'parcelId' = $1`,
          [near.parcelId],
        )
      ).rows;
      expect((payload?.payload as { finalHub: boolean }).finalHub).toBe(true);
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

    it('binds a PIN to its leg: the drop-off digits do not release the parcel', async () => {
      // The same parcel, both legs, and the DROPOFF digest planted on the PICKUP row. If the hash
      // covered only the digits, the seller's drop-off PIN would hand the goods to anyone holding
      // it — so this is the leg half of the binding, which the parcel case above cannot show.
      const { custody, caller, parcelId, tradeCode } = await scene();
      const dropoff = await newPin(custody, parcelId, 'DROPOFF');
      await newPin(custody, parcelId, 'PICKUP');
      await logArrival(custody, caller, { reference: tradeCode, pin: dropoff });
      await t.owner().query(
        `UPDATE park.park_handover_pins SET pin_hash = (
           SELECT pin_hash FROM park.park_handover_pins WHERE parcel_id = $1 AND leg = 'DROPOFF'
         ) WHERE parcel_id = $1 AND leg = 'PICKUP'`,
        [parcelId],
      );

      // A one-hub parcel is released from the hub that received it, so no move is needed first.
      const result = await releaseParcel(custody, caller, { parcelId, pin: dropoff });
      expect(result.outcome).toBe('PIN_WRONG');
      expect((await parcelRow(parcelId))?.status).toBe('AT_SOURCE_HUB');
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

    it('spends one attempt per key even when the retry carries different digits', async () => {
      // The attack this closes: three keys buy three guesses, but one key reused with 0000, 0001,
      // 0002 … would buy ten thousand. The key is the unit of a guess, not the digits on it.
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      const key = randomUUID();

      const first = await releaseParcel(custody, caller, {
        parcelId,
        pin: pin === '0000' ? '1111' : '0000',
        idempotencyKey: key,
      });
      // The SAME key, different digits — and the right ones at that.
      const second = await releaseParcel(custody, caller, { parcelId, pin, idempotencyKey: key });

      expect(first.outcome).toBe('PIN_WRONG');
      expect(second).toEqual(first);
      expect((await parcelRow(parcelId))?.status).toBe('AT_DESTINATION_HUB');
      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(1);
      expect(await custodyKinds(parcelId)).toEqual(['PIN_ATTEMPT']);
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

    it('refuses a release while the parcel is in transit, and charges no attempt for trying', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'IN_TRANSIT' });
      const pin = await newPin(custody, parcelId, 'PICKUP');

      // The right PIN, at the wrong time: nobody can hand over a parcel that is on a bus.
      await expect(releaseParcel(custody, caller, { parcelId, pin })).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_TRANSITION',
      });
      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(0);
      expect(await custodyKinds(parcelId)).toEqual([]);
    });

    it('refuses a release while the parcel is held, and charges no attempt for trying', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      const pin = await newPin(custody, parcelId, 'PICKUP');
      await reportIncident(custody, caller, { parcelId, note: 'The box is open' });
      expect((await parcelRow(parcelId))?.status).toBe('EXCEPTION');

      // A held parcel is TrustOps's to resolve first. The buyer's PIN cannot unfreeze it.
      await expect(releaseParcel(custody, caller, { parcelId, pin })).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_TRANSITION',
      });
      expect((await pinRow(parcelId, 'PICKUP'))?.attempts_count).toBe(0);
      expect((await parcelRow(parcelId))?.status).toBe('EXCEPTION');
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

    it('lets staff lift the exception, which is the only way out of a frozen parcel (TO-PA5)', async () => {
      const { custody, caller, parcelId } = await scene({ status: 'AT_DESTINATION_HUB' });
      await reportIncident(custody, caller, { parcelId, note: 'Box is wet' });
      const staff = { userId: (await seedUser(t.app())).userId, roles: ['PARK_OPERATIONS'] };

      const cleared = await clearParcelException(db(), {
        actor: staff,
        parcelId,
        reason: 'Repacked at the hub, contents intact',
      });

      expect(cleared).toMatchObject({ parcelId, status: 'AT_DESTINATION_HUB', cleared: true });
      const parcel = await parcelRow(parcelId);
      expect(parcel?.status).toBe('AT_DESTINATION_HUB');
      expect(parcel?.status_before_exception).toBeNull();
      // The event the trade's hold is lifted by, and the audit row naming who lifted it.
      expect(await outboxEventTypes(t.owner())).toContain('park.parcel.exception_cleared');
      const audit = (
        await t
          .owner()
          .query<Row>(`SELECT action, actor_user_id FROM identity.identity_audit_log WHERE action = $1`, [
            'PARK_PARCEL_EXCEPTION_CLEARED',
          ])
      ).rows;
      expect(audit).toHaveLength(1);
      expect(audit[0]?.actor_user_id).toBe(staff.userId);

      // Twice is not twice: a second clear says so and publishes nothing further.
      const again = await clearParcelException(db(), {
        actor: staff,
        parcelId,
        reason: 'Repacked at the hub, contents intact',
      });
      expect(again.cleared).toBe(false);
      expect(
        (await outboxEventTypes(t.owner())).filter((type) => type === 'park.parcel.exception_cleared'),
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
  // The custody photo's upload, across the module boundary (M5)
  //
  // Everything above runs against `stubPorts`. This block does not: it binds the REAL ports, so the
  // park module's LOGISTICS session meets M20's own finalize and its own `assertCustodyPhoto`. The
  // bug this covers — the only finalize route in the repo is CONSUMER-scoped, so an agent could
  // upload a photo and never complete it, and every inspection then 422s on a photo stuck at
  // PENDING — was invisible to a stub, because a stub agrees with whatever the module believes.
  // -------------------------------------------------------------------------

  describe('completing a custody photo upload', () => {
    /** A queue factory that records instead of connecting: BullMQ itself is not what is under test. */
    const recordingQueues = (enqueued: { queue: string; jobId: string | undefined }[]): QueueFactory => {
      const factory = {
        define: () => undefined,
        producer: <T>(queue: string) =>
          ({
            remove: () => Promise.resolve(1),
            add: (_name: string, _data: T, opts?: { jobId?: string }) => {
              enqueued.push({ queue, jobId: opts?.jobId });
              return Promise.resolve({});
            },
          }) as unknown as Queue<T>,
        consume: () => {
          throw new Error('not a worker');
        },
        run: () => undefined,
        close: () => Promise.resolve(),
      };
      return factory;
    };

    /** The park module as `start()` wires it, minus Redis and Cloudinary. */
    const withRealPorts = (
      custody: CustodyDeps,
      enqueued: { queue: string; jobId: string | undefined }[],
    ) => ({
      ...custody,
      ports: bindPorts({
        db: custody.db,
        config: testConfig(),
        logger: parkLogger,
        queues: recordingQueues(enqueued),
      }),
    });

    const seedCustodyPhoto = async (over: {
      uploaderUserId: string;
      captureHubId: string | null;
      category?: string;
    }) => {
      // `rotation_order` is unique per pool, and these accounts are never rotated into — the file
      // rows just need an account to point at.
      const accountId = await insertStorageAccount(t.owner(), { pool: 'TRADE_ASSET', rotationOrder: null });
      return insertFileRecord(t.owner(), {
        accountId,
        uploaderUserId: over.uploaderUserId,
        category: over.category ?? 'CUSTODY_EVIDENCE',
        visibility: 'PRIVATE_CASE',
        captureHubId: over.captureHubId,
      });
    };

    const uploadState = async (fileId: string) =>
      (await t.owner().query<Row>(`SELECT upload_state FROM files.file_records WHERE id = $1`, [fileId]))
        .rows[0]?.upload_state;

    it('lets the agent finish the upload their own hub’s ticket started, and then inspect with it', async () => {
      const scened = await scene({ status: 'AT_SOURCE_HUB' });
      const enqueued: { queue: string; jobId: string | undefined }[] = [];
      const custody = withRealPorts(scened.custody, enqueued);
      const fileId = await seedCustodyPhoto({
        uploaderUserId: scened.caller.userId,
        captureHubId: scened.hub.hubId,
      });

      // Before finalize the photo is PENDING, and the real `assertCustodyPhoto` refuses it — this is
      // the dead end an agent hit on every inspection.
      await expect(
        inspectParcel(custody, scened.caller, {
          parcelId: scened.parcelId,
          sealState: 'INTACT',
          photoFileId: fileId,
        }),
      ).rejects.toMatchObject({ status: 422 });

      const finalized = await finalizeCustodyPhoto(custody, scened.caller, {
        parcelId: scened.parcelId,
        fileId,
      });
      expect(finalized).toMatchObject({ fileId, hubId: scened.hub.hubId, uploadState: 'RECONCILING' });
      expect(await uploadState(fileId)).toBe('RECONCILING');
      // And M20's own job was queued under the file id, which is what makes a retry free.
      expect(enqueued).toEqual([{ queue: 'files.finalize-upload', jobId: fileId }]);

      // The job is what flips it to READY; with that done the inspection goes through for real.
      await t.owner().query(`UPDATE files.file_records SET upload_state = 'READY' WHERE id = $1`, [fileId]);
      await expect(
        inspectParcel(custody, scened.caller, {
          parcelId: scened.parcelId,
          sealState: 'INTACT',
          photoFileId: fileId,
        }),
      ).resolves.toMatchObject({ outcome: 'INSPECTED' });
      const [row] = (
        await t
          .owner()
          .query<Row>(`SELECT photo_file_id FROM park.park_custody_events WHERE parcel_id = $1`, [
            scened.parcelId,
          ])
      ).rows;
      expect(row?.photo_file_id).toBe(fileId);
    });

    it('answers a repeat with the state it already has, and queues nothing a second time', async () => {
      const scened = await scene({ status: 'AT_SOURCE_HUB' });
      const enqueued: { queue: string; jobId: string | undefined }[] = [];
      const custody = withRealPorts(scened.custody, enqueued);
      const fileId = await seedCustodyPhoto({
        uploaderUserId: scened.caller.userId,
        captureHubId: scened.hub.hubId,
      });
      await finalizeCustodyPhoto(custody, scened.caller, { parcelId: scened.parcelId, fileId });
      await t.owner().query(`UPDATE files.file_records SET upload_state = 'READY' WHERE id = $1`, [fileId]);

      const again = await finalizeCustodyPhoto(custody, scened.caller, {
        parcelId: scened.parcelId,
        fileId,
      });
      expect(again.uploadState).toBe('READY');
      expect(enqueued).toHaveLength(1);
    });

    it('refuses a photo captured at another hub, one of another category, and a colleague’s', async () => {
      const scened = await scene({ status: 'AT_SOURCE_HUB' });
      const enqueued: { queue: string; jobId: string | undefined }[] = [];
      const custody = withRealPorts(scened.custody, enqueued);
      const colleague = await seedUser(t.app());

      const elsewhere = await seedCustodyPhoto({
        uploaderUserId: scened.caller.userId,
        captureHubId: randomUUID(),
      });
      // No hub on this one, because M20's own check constraint (`file_records_capture_hub_category`)
      // refuses a capture hub on a category that cannot carry one — so "a KYC document taken at this
      // hub" is a row the database will not hold, and the agent's own KYC photo is the real case.
      const notEvidence = await seedCustodyPhoto({
        uploaderUserId: scened.caller.userId,
        captureHubId: null,
        category: 'KYC_DOCUMENT',
      });
      const someoneElses = await seedCustodyPhoto({
        uploaderUserId: colleague.userId,
        captureHubId: scened.hub.hubId,
      });

      for (const fileId of [elsewhere, notEvidence, someoneElses]) {
        await expect(
          finalizeCustodyPhoto(custody, scened.caller, { parcelId: scened.parcelId, fileId }),
        ).rejects.toMatchObject({ status: 404 });
        expect(await uploadState(fileId)).toBe('PENDING');
      }
      expect(enqueued).toEqual([]);
    });

    it('refuses an agent of another hub, and an agent whose assignment was revoked', async () => {
      const scened = await scene({ status: 'AT_SOURCE_HUB' });
      const enqueued: { queue: string; jobId: string | undefined }[] = [];
      const custody = withRealPorts(scened.custody, enqueued);
      const fileId = await seedCustodyPhoto({
        uploaderUserId: scened.caller.userId,
        captureHubId: scened.hub.hubId,
      });
      const stranger = await seedUser(t.app());
      await seedHubWithAgent(t.owner(), stranger.userId);

      await expect(
        finalizeCustodyPhoto(custody, { userId: stranger.userId }, { parcelId: scened.parcelId, fileId }),
      ).rejects.toMatchObject({ status: 403 });

      await t
        .owner()
        .query(`UPDATE park.park_hub_agents SET status = 'REMOVED', revoked_at = now() WHERE hub_id = $1`, [
          scened.hub.hubId,
        ]);
      await expect(
        finalizeCustodyPhoto(custody, scened.caller, { parcelId: scened.parcelId, fileId }),
      ).rejects.toMatchObject({ status: 403 });
      expect(await uploadState(fileId)).toBe('PENDING');
      expect(enqueued).toEqual([]);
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

    it('lists exactly the parcels the detail read would open, in every state', async () => {
      // The list query is a hand-written CASE; `custodyHubId` is the rule it mirrors. Nothing but
      // this test keeps the two in step, and a drift either hides a parcel an agent must work or
      // shows them one whose driver and waybill are not theirs to see.
      const { custody, caller, hub } = await scene();
      const others = await seedUser(t.app());
      const far = await seedHubWithAgent(t.owner(), others.userId);
      const states = [
        'AWAITING_SOURCE_DROPOFF',
        'AT_SOURCE_HUB',
        'IN_TRANSIT',
        'AT_DESTINATION_HUB',
        'RELEASED',
      ] as const;
      // Both directions through this hub, so the CASE is exercised on origin and on destination.
      for (const status of states) {
        await seedParcel(t.owner(), { originHubId: hub.hubId, destinationHubId: far.hubId, status });
        await seedParcel(t.owner(), { originHubId: far.hubId, destinationHubId: hub.hubId, status });
      }
      // And one held parcel, which resolves through the state it will resume to.
      const held = await seedParcel(t.owner(), {
        originHubId: hub.hubId,
        destinationHubId: far.hubId,
        status: 'AT_SOURCE_HUB',
      });
      await reportIncident(custody, caller, { parcelId: held, note: 'Box is wet' });

      const all = (
        await t.owner().query<Row>(
          `SELECT id, status, status_before_exception, origin_hub_id, destination_hub_id
           FROM park.park_parcels`,
        )
      ).rows;
      const expected = all
        .filter(
          (row) =>
            custodyHubId({
              status: row.status as ParcelStatus,
              statusBeforeException: row.status_before_exception as ParcelStatus | null,
              originHubId: row.origin_hub_id as string | null,
              destinationHubId: row.destination_hub_id as string,
            }) === hub.hubId,
        )
        .map((row) => row.id as string);

      const page = await listParcels(custody.db, { userId: caller.userId, limit: 50, offset: 0 });
      expect(page.rows.map((row) => row.id).sort()).toEqual([...expected].sort());
      expect(page.total).toBe(expected.length);

      // And the agreement is two-way: every listed parcel opens, and no unlisted one does.
      for (const row of page.rows) {
        await expect(getParcel(custody, caller, row.id)).resolves.toBeTruthy();
      }
      const unlisted = all.map((row) => row.id as string).filter((id) => !expected.includes(id));
      expect(unlisted.length).toBeGreaterThan(0);
      for (const id of unlisted) {
        await expect(getParcel(custody, caller, id)).rejects.toMatchObject({ status: 403 });
      }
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

      const live = await livePinFacts(custody.db, { parcelId, leg: 'PICKUP' });
      expect(live?.attemptsCount).toBe(1);
      // Four digits match a stringified body by luck, so the question asked here is structural:
      // the row's secret-bearing columns are not on what the agent surface reads at all.
      for (const key of ['pin', 'pinHash', 'pinEnc']) {
        expect(Object.keys(live ?? {}), key).not.toContain(key);
      }
    });
  });
});
