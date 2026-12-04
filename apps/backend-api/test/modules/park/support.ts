// A stand-in for the questions the park module asks of other modules (services/ports.ts), so the services
// are tested against a real database without a Cloudinary account or a city catalogue.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type {
  FileFacts,
  LocationLabel,
  ParkPorts,
  StaffViewer,
} from '../../../src/modules/park/services/ports.js';
import type { Db } from '../../../src/db/index.js';
import { createEncryption } from '../../../src/platform/crypto/encryption.js';
import { createHmacHasher } from '../../../src/platform/crypto/hmac.js';
import { ApiError } from '../../../src/platform/errors.js';
import type { CustodyDeps } from '../../../src/modules/park/services/custody.service.js';
import { NO_PIN_BUDGET, type PinBudget } from '../../../src/modules/park/infrastructure/redis/pin-budget.js';
import { testConfig } from '../identity/support.js';
import { PARK_COMPANY_ID } from '../../../src/modules/logistics/domain/company.js';
import { silentLogger } from '../trust/support.js';

export interface StubPorts extends ParkPorts {
  files: Map<string, FileFacts>;
  /** Trade code -> trade id, for `findTradeIdByCode` (T-092's arrival by code). */
  trades: Map<string, string>;
  /** File id -> the hub it was captured at, for `assertCustodyPhoto`. */
  custodyPhotos: Map<string, { hubId: string; ready: boolean }>;
  ticketed: { uploaderUserId: string; hubId: string; contentType: string }[];
  /**
   * The finalize calls the park module made. A STAND-IN, deliberately shallow: the real port is the
   * one place where the park module's LOGISTICS session meets M20's CONSUMER-scoped upload path, and
   * a stub agreeing with itself is exactly how that gap went unnoticed. `custody.int.test.ts` crosses
   * it for real, through `bindPorts`.
   */
  finalized: { fileId: string; uploaderUserId: string; hubId: string }[];
  cities: Map<string, LocationLabel>;
  granted: string[];
  revoked: string[];
  signed: { fileId: string; viewer: StaffViewer }[];
  failGrant: boolean;
}

export const STATE_ID = randomUUID();
export const CITY_ID = randomUUID();
export const OTHER_CITY_ID = randomUUID();
export const OTHER_STATE_ID = randomUUID();

export function stubPorts(): StubPorts {
  const ports: StubPorts = {
    files: new Map(),
    trades: new Map(),
    custodyPhotos: new Map(),
    ticketed: [],
    finalized: [],
    cities: new Map([
      [CITY_ID, { cityId: CITY_ID, stateId: STATE_ID, stateName: 'Lagos', cityName: 'Ikeja', active: true }],
      [
        OTHER_CITY_ID,
        {
          cityId: OTHER_CITY_ID,
          stateId: OTHER_STATE_ID,
          stateName: 'Plateau',
          cityName: 'Jos',
          active: true,
        },
      ],
    ]),
    granted: [],
    revoked: [],
    signed: [],
    failGrant: false,
    findFile: (fileId) => Promise.resolve(ports.files.get(fileId)),

    findTradeIdByCode: (tradeCode) => Promise.resolve(ports.trades.get(tradeCode.toUpperCase())),

    tradeCodes: (tradeIds) =>
      Promise.resolve(
        new Map(
          [...ports.trades.entries()]
            .filter(([, id]) => tradeIds.includes(id))
            .map(([code, id]) => [id, code]),
        ),
      ),

    createCustodyUploadTicket: (input) => {
      ports.ticketed.push(input);
      const fileId = randomUUID();
      ports.custodyPhotos.set(fileId, { hubId: input.hubId, ready: true });
      return Promise.resolve({
        fileId,
        cloudName: 'test',
        uploadUrl: 'https://upload.test/v1',
        params: { api_key: 'test', signature: 'test' },
        maxBytes: 15_000_000,
        expiresAt: new Date(Date.now() + 600_000),
      });
    },

    finalizeCustodyPhoto: ({ fileId, uploaderUserId, hubId }) => {
      const photo = ports.custodyPhotos.get(fileId);
      if (!photo || photo.hubId !== hubId) {
        return Promise.reject(new ApiError(404, 'NOT_FOUND', 'That upload does not belong to this parcel'));
      }
      ports.custodyPhotos.set(fileId, { hubId, ready: true });
      ports.finalized.push({ fileId, uploaderUserId, hubId });
      return Promise.resolve({ fileId, uploadState: 'READY' });
    },

    assertCustodyPhoto: (fileId, hubId) => {
      const photo = ports.custodyPhotos.get(fileId);
      if (!photo || !photo.ready || photo.hubId !== hubId) {
        return Promise.reject(
          new ApiError(422, 'VALIDATION_FAILED', 'That photo cannot be used as custody evidence'),
        );
      }
      return Promise.resolve();
    },
    grantReviewerAccess: (fileId) => {
      if (ports.failGrant) return Promise.reject(new Error('grant failed'));
      ports.granted.push(fileId);
      return Promise.resolve();
    },
    revokeReviewerAccess: (fileId) => {
      ports.revoked.push(fileId);
      return Promise.resolve();
    },
    cityBelongsToState: (stateId, cityId) => {
      const city = ports.cities.get(cityId);
      return Promise.resolve(city !== undefined && city.active && city.stateId === stateId);
    },
    locationLabels: (cityIds) =>
      Promise.resolve(
        cityIds.flatMap((id) => (ports.cities.has(id) ? [ports.cities.get(id) as LocationLabel] : [])),
      ),
    cityIdsOfState: (stateId) =>
      Promise.resolve([...ports.cities.values()].filter((c) => c.stateId === stateId).map((c) => c.cityId)),
    signDocument: (fileId, viewer) => {
      ports.signed.push({ fileId, viewer });
      const file = ports.files.get(fileId);
      return Promise.resolve(
        file && file.status === 'ACTIVE'
          ? {
              url: `https://files.test/${fileId}`,
              expiresAt: new Date(Date.now() + 300_000),
              contentType: file.contentType,
            }
          : undefined,
      );
    },
  };
  return ports;
}

/** A KYC document the uploader finished. */
export function addFile(ports: StubPorts, userId: string, overrides: Partial<FileFacts> = {}): string {
  const id = randomUUID();
  ports.files.set(id, {
    id,
    uploaderUserId: userId,
    category: 'KYC_DOCUMENT',
    status: 'ACTIVE',
    uploadState: 'READY',
    contentType: 'image/jpeg',
    ...overrides,
  });
  return id;
}

export const logger = silentLogger();

/** What a raw query returns when the test only compares it. */
export type Row = Record<string, unknown>;

/**
 * Every key in a response, nested, as dotted paths.
 *
 * C23 is a rule about what a document *carries*, so it is asserted by key and never by a regex over the
 * serialised values: `fee` is three valid hex characters, so roughly one UUID in twenty contains it and the
 * review caught exactly that — `"cityId":"0cb4f3d7-c2e4-4fee-…"` failing a money assertion.
 */
export function keyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value))
    return value.flatMap((item, index) => keyPaths(item, `${prefix}[${String(index)}]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    return [path, ...keyPaths(child, path)];
  });
}

/** The names money would arrive under. Matched against keys, not values. */
export const MONEY_KEY = /fee|amount|minor|price|payout|naira|ngn|currency|total/i;

/** The money-shaped keys a document carries, which for anything in park must be none (C23). */
export const moneyKeys = (value: unknown): string[] =>
  keyPaths(value).filter((path) => MONEY_KEY.test(path.split('.').pop() ?? ''));

/** The truncate between tests removes the seeded Park company (migration 0057), so each test puts it back. */
export const ensureParkCompany = (owner: pg.Pool) =>
  owner.query(
    `INSERT INTO logistics.logistics_companies (id, name, status, is_default)
     VALUES ($1, 'Komtru Park', 'ENABLED', true) ON CONFLICT (id) DO NOTHING`,
    [PARK_COMPANY_ID],
  );

export const verifyIdentity = (owner: pg.Pool, userId: string) =>
  owner.query(`UPDATE identity.users SET verification_level = 'IDENTITY_VERIFIED' WHERE id = $1`, [userId]);

/** Every field and document a complete application needs, with files the uploader owns. */
export function completeDraft(ports: StubPorts, uploaderUserId: string) {
  return {
    operatorName: 'God is Good Motors',
    branchName: 'Jibowu Park Hub',
    addressLine: 'Jibowu Bus Terminal, Lagos Mainland',
    landmark: 'Opposite the overhead bridge',
    stateId: STATE_ID,
    cityId: CITY_ID,
    contactPhone: '0803 123 4567',
    applicantFullName: 'Ngozi Okafor',
    documents: [
      { docType: 'IDENTITY_DOCUMENT' as const, slot: 1, fileId: addFile(ports, uploaderUserId) },
      { docType: 'AUTHORIZATION_EVIDENCE' as const, slot: 1, fileId: addFile(ports, uploaderUserId) },
    ],
  };
}

// --- custody (T-092) ---------------------------------------------------------------------------

/**
 * The custody dependencies, with the test config's pepper and encryption key and NO Redis budget.
 *
 * The per-parcel, per-agent and per-hub budgets are Redis's and are tested against a real client in
 * the routes suite; a service test that charged them would fail on its second case for a reason that
 * has nothing to do with custody.
 */
export const custodyDeps = (db: Db, ports: ParkPorts, budget: PinBudget = NO_PIN_BUDGET): CustodyDeps => {
  const config = testConfig();
  if (!config.identity.hmacPepper) throw new Error('the test config lost its pepper');
  return {
    db,
    ports,
    hasher: createHmacHasher(config.identity.hmacPepper),
    encryption: createEncryption(config),
    pinBudget: budget,
  };
};

export interface SeededHub {
  hubId: string;
  agentUserId: string;
  memberId: string;
  agentId: string;
}

/**
 * An ACTIVE, OPEN hub with one ACTIVE agent carrying the flags given.
 *
 * `can_release` needs a TrustOps approver id (the table's own CHECK), which is why one is written
 * whenever the flag is asked for — and only then.
 */
export async function seedHubWithAgent(
  owner: pg.Pool,
  userId: string,
  flags: {
    canReceive?: boolean;
    canInspect?: boolean;
    canRelease?: boolean;
    status?: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'REMOVED';
    memberStatus?: 'INVITED' | 'ACTIVE';
    hubStatus?: 'PENDING' | 'ACTIVE' | 'SUSPENDED';
    operatingState?: 'OPEN' | 'CLOSED' | 'FULL' | 'UNABLE_TO_RECEIVE';
    cityId?: string;
  } = {},
): Promise<SeededHub> {
  await ensureParkCompany(owner);
  const canRelease = flags.canRelease ?? true;
  const hubId = (
    await owner.query<{ id: string }>(
      `INSERT INTO park.park_hubs (code, name, operator_name, branch, city_id, address_line, status, operating_state, verified_at)
       VALUES ($1, 'Jibowu Park Hub', 'God is Good Motors', 'Jibowu', $2, $3, $4, $5, now()) RETURNING id`,
      [
        `H-${randomUUID().slice(0, 6)}`,
        flags.cityId ?? CITY_ID,
        `${randomUUID()} Ikorodu Road`,
        flags.hubStatus ?? 'ACTIVE',
        flags.operatingState ?? 'OPEN',
      ],
    )
  ).rows[0]?.id;
  if (!hubId) throw new Error('seedHubWithAgent: no hub');

  const memberId = (
    await owner.query<{ id: string }>(
      `INSERT INTO logistics.logistics_company_members (company_id, user_id, role, status)
       VALUES ($1, $2, 'OPERATOR', $3) RETURNING id`,
      [PARK_COMPANY_ID, userId, flags.memberStatus ?? 'ACTIVE'],
    )
  ).rows[0]?.id;
  if (!memberId) throw new Error('seedHubWithAgent: no member');

  const agentId = (
    await owner.query<{ id: string }>(
      `INSERT INTO park.park_hub_agents
         (hub_id, member_id, user_id, role_label, status, can_receive, can_inspect, can_release, can_add_staff, release_approved_by)
       VALUES ($1, $2, $3, 'PRIMARY_AGENT', $4, $5, $6, $7, false, $8) RETURNING id`,
      [
        hubId,
        memberId,
        userId,
        flags.status ?? 'ACTIVE',
        flags.canReceive ?? true,
        flags.canInspect ?? true,
        canRelease,
        canRelease ? randomUUID() : null,
      ],
    )
  ).rows[0]?.id;
  if (!agentId) throw new Error('seedHubWithAgent: no assignment');

  return { hubId, agentUserId: userId, memberId, agentId };
}

/** A parcel, created directly: T-093 owns the ship step that creates one for real. */
export async function seedParcel(
  owner: pg.Pool,
  input: {
    tradeId?: string;
    originHubId?: string | null;
    destinationHubId: string;
    status?: string;
    waybill?: string | null;
  },
): Promise<string> {
  const tradeId = input.tradeId ?? randomUUID();
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO park.park_parcels (trade_id, origin_hub_id, destination_hub_id, status, waybill)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      tradeId,
      input.originHubId ?? null,
      input.destinationHubId,
      input.status ?? 'AWAITING_SOURCE_DROPOFF',
      input.waybill ?? null,
    ],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error('seedParcel: no row');
  return id;
}
