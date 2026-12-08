// The canned platform API. It answers the routes the frontends call, from `fixtures.ts`, and nothing else:
// no database, no Redis, no backend process. A route it does not know answers 404 and is logged as
// UNMATCHED, which is how a ticket finds out what its screen needs next.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { checkFixtures } from './contracts.ts';
import {
  addressesFor,
  disputeDetailFor,
  disputeEvidenceFor,
  disputesFor,
  deliveryDeadlineFor,
  disputeTimelineFor,
  tradeRefundsFor,
  evidenceComparisonFor,
  fileFor,
  geoCitiesOf,
  geoStates,
  inspectionFor,
  tradeRatingFor,
  notificationsFor,
  meFor,
  myPassportFor,
  myRatingsFor,
  merchantApplicationFor,
  passportFor,
  passportRatingsFor,
  paymentStatusFor,
  payoutAccountsFor,
  payoutBanks,
  tradeActivityFor,
  termsVersionsFor,
  payoutSummaryFor,
  payoutsFor,
  shipOptionsFor,
  tradeDisputeFor,
  tradeEvidenceFor,
  tradeFor,
  STANDARD_VERSION_IDS_LIST,
  tradeStandardFor,
  tradesFor,
  verificationStatusFor,
  viewerFactsFor,
} from './fixtures.ts';
import {
  isParkAgent,
  PARK_PICKUP_PIN,
  PARK_PIN_REFUSAL,
  parkAgentEvents,
  parkAgentHandovers,
  parkAgentFrozenArrival,
  parkAgentRelease,
  parkAgentHubs,
  parkAgentParcel,
  parkAgentParcels,
  parkLogisticsMe,
} from './parkAgent.ts';
import {
  adminCompanies,
  adminCompanyMembers,
  adminPackage,
  adminPackages,
  isCourier,
  logisticsInvitationsFor,
  logisticsMeFor,
  logisticsMembersFor,
  logisticsPackageFor,
  logisticsPackagesFor,
} from './logistics.ts';
import { adminUserFor, approvalsFor, directoryFor, invitationsFor } from './teamOps.ts';
import { disputeQueue, settlementSummary, settlements, staffDisputeFor, staffMe } from './disputesOps.ts';
import { complianceHits, riskQueue, riskReviewFor, watchlist } from './riskOps.ts';
import { accessTokenFor, readBearer, readRefreshToken, refreshTokenFor, type Identity } from './identity.ts';

export const STANDIN_DEFAULT_PORT = 7913;

export interface Reply {
  status: number;
  body?: unknown;
}

/** The `:name` segments of a route's path, by name. */
type Params = Readonly<Record<string, string>>;

/** A route the apps call without a session: the refresh token in the body is its own proof. */
type PublicRoute = {
  method: 'POST';
  path: string;
  kind: 'public';
  handle: (body: unknown) => Reply;
};

/** A route the apps call with a bearer token from a consumer session. */
type ConsumerRoute = {
  method: 'GET';
  path: string;
  kind: 'consumer';
  handle: (identity: Identity, params: Params, query: URLSearchParams) => Reply;
};

/** F-065: a read the logistics portal calls with a bearer token from a LOGISTICS session. */
type LogisticsRoute = {
  method: 'GET';
  path: string;
  kind: 'logistics';
  handle: (identity: Identity, params: Params, query: URLSearchParams) => Reply;
};

/** F-035: a read the operations app calls with a bearer token from a STAFF session. */
type StaffRoute = {
  method: 'GET';
  path: string;
  kind: 'staff';
  handle: (identity: Identity, params: Params, query: URLSearchParams) => Reply;
};

/** A public read, which the apps call with no session (a trade standard is published to everyone). */
type AnonymousRoute = {
  method: 'GET';
  path: string;
  kind: 'anonymous';
  handle: (params: Params) => Reply;
};

const ACCESS_LIFETIME_MS = 15 * 60 * 1000;

const problem = (status: number, title: string, detail?: string): Reply => ({
  status,
  body: { type: 'about:blank', title, status, ...(detail === undefined ? {} : { detail }) },
});

/** A list the app pages through. The fixtures fit on one page, so the cursor is always null. */
const page = (items: unknown[]): Reply => ({ status: 200, body: { items, nextCursor: null } });

type Route = PublicRoute | ConsumerRoute | LogisticsRoute | StaffRoute | AnonymousRoute;

const courierOnly = (
  identity: Identity,
  reply: (persona: Parameters<typeof logisticsMeFor>[0]) => Reply,
): Reply =>
  isCourier(identity.persona.id)
    ? reply(identity.persona.id)
    : problem(403, "This account isn't attached to a logistics company");

const ROUTES: readonly Route[] = [
  // F-035: the TrustOps dispute screens. The settlements paths come before `/admin/disputes/:id`.
  { method: 'GET', path: '/admin/me', kind: 'staff', handle: () => ({ status: 200, body: staffMe() }) },
  {
    method: 'GET',
    path: '/admin/disputes/queue',
    kind: 'staff',
    handle: () => ({ status: 200, body: disputeQueue() }),
  },
  {
    method: 'GET',
    path: '/admin/disputes/settlements',
    kind: 'staff',
    handle: () => ({ status: 200, body: settlements() }),
  },
  {
    method: 'GET',
    path: '/admin/disputes/settlements/summary',
    kind: 'staff',
    handle: () => ({ status: 200, body: settlementSummary() }),
  },
  {
    method: 'GET',
    path: '/admin/disputes/:id',
    kind: 'staff',
    handle: (_identity, params) => {
      const found = staffDisputeFor(params.id ?? '');
      return found === null ? problem(404, 'No such dispute') : { status: 200, body: found };
    },
  },
  // F-052: the TrustOps risk screens. The static paths come before `/admin/risk/cases/:id`.
  {
    method: 'GET',
    path: '/admin/risk/cases',
    kind: 'staff',
    handle: () => ({ status: 200, body: riskQueue() }),
  },
  {
    method: 'GET',
    path: '/admin/risk/cases/:id',
    kind: 'staff',
    handle: (_identity, params) => {
      const found = riskReviewFor(params.id ?? '');
      return found === null ? problem(404, 'No such review') : { status: 200, body: found };
    },
  },
  {
    method: 'GET',
    path: '/admin/risk/watchlist',
    kind: 'staff',
    handle: () => ({ status: 200, body: watchlist() }),
  },
  {
    method: 'GET',
    path: '/admin/risk/compliance',
    kind: 'staff',
    handle: () => ({ status: 200, body: complianceHits() }),
  },
  {
    method: 'GET',
    path: '/logistics/me',
    kind: 'logistics',
    handle: (identity) =>
      isParkAgent(identity.persona.id)
        ? { status: 200, body: parkLogisticsMe() }
        : courierOnly(identity, (persona) => ({ status: 200, body: logisticsMeFor(persona) })),
  },
  // F-061: the Park Agent app's reads. Writes are not served (see the runbook).
  {
    method: 'GET',
    path: '/park/agent/me',
    kind: 'logistics',
    handle: () => ({ status: 200, body: parkAgentHubs() }),
  },
  {
    method: 'GET',
    path: '/park/agent/parcels',
    kind: 'logistics',
    handle: (_identity, _params, query) => ({ status: 200, body: parkAgentParcels(query.get('status')) }),
  },
  {
    method: 'GET',
    path: '/park/agent/handovers',
    kind: 'logistics',
    handle: () => ({ status: 200, body: parkAgentHandovers() }),
  },
  {
    method: 'GET',
    path: '/park/agent/parcels/:id/events',
    kind: 'logistics',
    handle: () => ({ status: 200, body: parkAgentEvents() }),
  },
  {
    method: 'GET',
    path: '/park/agent/parcels/:id',
    kind: 'logistics',
    handle: (_identity, params) => {
      const found = parkAgentParcel(params['id'] ?? '');
      return found === undefined ? problem(404, 'Not found') : { status: 200, body: found };
    },
  },
  {
    method: 'GET',
    path: '/logistics/members',
    kind: 'logistics',
    handle: (identity) => courierOnly(identity, () => ({ status: 200, body: logisticsMembersFor() })),
  },
  {
    method: 'GET',
    path: '/logistics/invitations',
    kind: 'logistics',
    handle: (identity) => courierOnly(identity, () => ({ status: 200, body: logisticsInvitationsFor() })),
  },
  // T-162: the portal's package pipeline. The list is the caller's own company's, and a `companyId`
  // in the query changes nothing — the same answer the real route gives, which is the point of
  // serving it here. The four writes are not served (see the runbook's limits).
  {
    method: 'GET',
    path: '/logistics/packages',
    kind: 'logistics',
    handle: (identity, _params, query) =>
      courierOnly(identity, () => ({ status: 200, body: logisticsPackagesFor(query.get('status')) })),
  },
  {
    method: 'GET',
    path: '/logistics/packages/:id',
    kind: 'logistics',
    handle: (identity, params) =>
      courierOnly(identity, () => {
        const found = logisticsPackageFor(params['id'] ?? '');
        // Another company's package is a 404, not a 403: the endpoint is not an existence oracle.
        return found === null ? problem(404, 'No such package') : { status: 200, body: found };
      }),
  },
  // T-149: the console's Logistics tab — partners, their rosters, and every company's packages.
  {
    method: 'GET',
    path: '/admin/logistics/companies',
    kind: 'staff',
    handle: (_identity, _params, query) => ({ status: 200, body: adminCompanies(query.get('status')) }),
  },
  {
    method: 'GET',
    path: '/admin/logistics/companies/:id/members',
    kind: 'staff',
    handle: (_identity, params) => ({ status: 200, body: adminCompanyMembers(params['id'] ?? '') }),
  },
  {
    method: 'GET',
    path: '/admin/logistics/packages',
    kind: 'staff',
    handle: (_identity, _params, query) => ({
      status: 200,
      body: adminPackages(query.get('status'), query.get('companyId')),
    }),
  },
  {
    method: 'GET',
    path: '/admin/logistics/packages/:id',
    kind: 'staff',
    handle: (_identity, params) => {
      const found = adminPackage(params['id'] ?? '');
      return found === null ? problem(404, 'No such package') : { status: 200, body: found };
    },
  },
  // F-054: Team & access — the directory, one person, staff invitations and approvals.
  {
    method: 'GET',
    path: '/admin/users',
    kind: 'staff',
    // The platform answers 400 to a search with no reason (every admin read is logged with one), so the
    // stand-in does too: a walk must not pass on a call the real API would refuse.
    handle: (_identity, _params, query) =>
      (query.get('reason') ?? '').trim() === ''
        ? problem(400, 'A reason is required', 'Say why you are doing this')
        : { status: 200, body: directoryFor(query.get('q')) },
  },
  {
    method: 'GET',
    path: '/admin/users/:id',
    kind: 'staff',
    handle: (_identity, params) => {
      const found = adminUserFor(params['id'] ?? '');
      return found === null ? problem(404, 'No such person') : { status: 200, body: found };
    },
  },
  {
    method: 'GET',
    path: '/admin/staff-invitations',
    kind: 'staff',
    handle: (_identity, _params, query) => ({ status: 200, body: invitationsFor(query.get('status')) }),
  },
  {
    method: 'GET',
    path: '/admin/approvals',
    kind: 'staff',
    handle: (_identity, _params, query) => ({ status: 200, body: approvalsFor(query.get('status')) }),
  },
  {
    method: 'GET',
    path: '/admin/impersonation',
    kind: 'staff',
    handle: () => ({ status: 200, body: { session: null } }),
  },
  // F-061: the one write the stand-in serves, so U6 can be drawn. Every arrival answers as a damaged parcel
  // the server froze, whatever the body. It is `public` only because a `public` route needs no identity; it
  // proves nothing about the real route's scope or checks (the backend's own tests do).
  {
    method: 'POST',
    path: '/park/agent/arrivals',
    kind: 'public',
    handle: () => ({ status: 200, body: parkAgentFrozenArrival() }),
  },
  // F-062: the handover. The PIN decides the answer, because U4 and U5 are the two answers to it — the
  // reference's own `4471` releases the parcel, and anything else is the 422 U5 draws. Like the arrival above it
  // is `public` only because a `public` route needs no identity, and it proves nothing about the real route's
  // scope, its three-attempt cap or its idempotency (the backend's own tests do).
  {
    method: 'POST',
    path: '/park/agent/parcels/:id/release',
    kind: 'public',
    handle: (body) => {
      const pin = (body as { pin?: unknown } | null | undefined)?.pin;
      return pin === PARK_PICKUP_PIN
        ? { status: 200, body: parkAgentRelease() }
        : { status: 422, body: PARK_PIN_REFUSAL };
    },
  },
  {
    method: 'POST',
    path: '/auth/refresh',
    kind: 'public',
    handle: (body) => {
      const refreshToken = (body as { refreshToken?: unknown } | null | undefined)?.refreshToken;
      const identity = readRefreshToken(refreshToken);
      if (identity === null) return problem(401, 'Refresh token not minted by the visual-check stand-in');
      return {
        status: 200,
        body: {
          accessToken: accessTokenFor(identity.persona, identity.scenario, Date.now()),
          // Rotated the way the backend rotates: same persona and scenario, so the cookie keeps working.
          refreshToken: refreshTokenFor(identity.persona, identity.scenario),
          scope: identity.persona.scope,
          expiresIn: ACCESS_LIFETIME_MS / 1000,
          expiresAt: Date.now() + ACCESS_LIFETIME_MS,
        },
      };
    },
  },
  {
    method: 'GET',
    path: '/me/viewer',
    kind: 'consumer',
    handle: ({ persona }) => ({ status: 200, body: viewerFactsFor(persona.id) }),
  },
  {
    method: 'GET',
    path: '/me',
    kind: 'consumer',
    handle: ({ persona, scenario }) => ({ status: 200, body: meFor(persona.id, scenario) }),
  },
  {
    method: 'GET',
    path: '/merchant/applications/me',
    kind: 'consumer',
    handle: ({ persona, scenario }) => ({
      status: 200,
      body: merchantApplicationFor(persona.id, scenario),
    }),
  },
  {
    method: 'GET',
    path: '/trades',
    kind: 'consumer',
    handle: ({ persona, scenario }) => page(tradesFor(persona.id, scenario)),
  },
  {
    method: 'GET',
    path: '/trades/:id',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const trade = tradeFor(persona.id, scenario, id ?? '');
      return trade === null ? problem(404, 'Trade not found', id) : { status: 200, body: trade };
    },
  },
  {
    method: 'GET',
    path: '/notifications',
    kind: 'consumer',
    handle: ({ persona, scenario }) => ({ status: 200, body: notificationsFor(persona.id, scenario) }),
  },
  {
    method: 'GET',
    path: '/trades/:id/dispute',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const tradeId = id ?? '';
      // The case is read from a trade the person can see; a trade that is not theirs is not found, not empty.
      if (tradeFor(persona.id, scenario, tradeId) === null) return problem(404, 'Trade not found', tradeId);
      return { status: 200, body: tradeDisputeFor(persona.id, scenario, tradeId) };
    },
  },
  {
    method: 'GET',
    path: '/trades/:id/refunds',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const refunds = tradeRefundsFor(persona.id, scenario, id ?? '');
      return refunds === null ? problem(404, 'Trade not found', id) : { status: 200, body: { refunds } };
    },
  },
  {
    method: 'GET',
    path: '/trades/:id/payment/status',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const status = paymentStatusFor(persona.id, scenario, id ?? '');
      return status === null ? problem(404, 'Trade not found', id) : { status: 200, body: status };
    },
  },
  {
    method: 'GET',
    path: '/trades/:id/inspection',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const inspection = inspectionFor(persona.id, scenario, id ?? '');
      return inspection === null ? problem(404, 'Trade not found', id) : { status: 200, body: inspection };
    },
  },
  {
    method: 'GET',
    path: '/trades/:id/rating',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const rating = tradeRatingFor(persona.id, scenario, id ?? '');
      return rating === null ? problem(404, 'Trade not found', id) : { status: 200, body: rating };
    },
  },
  {
    method: 'GET',
    path: '/verification/status',
    kind: 'consumer',
    handle: ({ persona }) => ({ status: 200, body: verificationStatusFor(persona.id) }),
  },
  {
    method: 'GET',
    path: '/me/payout-accounts',
    kind: 'consumer',
    handle: ({ persona }) => ({ status: 200, body: { accounts: payoutAccountsFor(persona.id) } }),
  },
  {
    // F-040: the state and city dropdowns of the merchant application's business step.
    method: 'GET',
    path: '/geo/states',
    kind: 'anonymous',
    handle: () => page(geoStates()),
  },
  {
    method: 'GET',
    path: '/geo/states/:stateId/cities',
    kind: 'anonymous',
    handle: ({ stateId }) => page(geoCitiesOf(stateId ?? '')),
  },
  {
    // F-040: the banks of the application's payout step.
    method: 'GET',
    path: '/payouts/banks',
    kind: 'consumer',
    handle: () => ({ status: 200, body: { banks: payoutBanks() } }),
  },
  {
    method: 'GET',
    path: '/me/addresses',
    kind: 'consumer',
    handle: ({ persona }) => page(addressesFor(persona.id)),
  },
  {
    // F-016: a public Trust Passport, read by a stranger.
    method: 'GET',
    path: '/passports/:slug',
    kind: 'anonymous',
    handle: ({ slug }) => {
      const passport = passportFor(slug ?? '');
      return passport === null ? problem(404, 'No Trust Passport here') : { status: 200, body: passport };
    },
  },
  {
    method: 'GET',
    path: '/passports/:slug/ratings',
    kind: 'anonymous',
    handle: ({ slug }) => page(passportRatingsFor(slug ?? '')),
  },
  {
    method: 'GET',
    path: '/me/passport',
    kind: 'consumer',
    handle: ({ persona }) => ({ status: 200, body: myPassportFor(persona.id) }),
  },
  {
    method: 'GET',
    path: '/me/passport/ratings',
    kind: 'consumer',
    handle: ({ persona }) => page(myRatingsFor(persona.id)),
  },
  {
    // I4: nobody in the fixtures has blocked anyone.
    method: 'GET',
    path: '/passports/:slug/relationship',
    kind: 'consumer',
    handle: () => ({ status: 200, body: { blocked: false } }),
  },
  {
    // Start a Trade's category list (CT-B1, CT-S1). Page-paged, unlike the cursor lists above.
    method: 'GET',
    path: '/config/trade-standards',
    kind: 'anonymous',
    handle: () => {
      const items = STANDARD_VERSION_IDS_LIST.map(tradeStandardFor).filter((standard) => standard !== null);
      return { status: 200, body: { items, page: 1, limit: 100, total: items.length } };
    },
  },
  {
    method: 'GET',
    path: '/config/trade-standards/versions/:id',
    kind: 'anonymous',
    handle: ({ id }) => {
      const standard = tradeStandardFor(id ?? '');
      return standard === null
        ? problem(404, 'Trade standard version not found', id)
        : { status: 200, body: standard };
    },
  },
  {
    method: 'GET',
    path: '/disputes',
    kind: 'consumer',
    handle: ({ persona, scenario }) => page(disputesFor(persona.id, scenario)),
  },
  {
    method: 'GET',
    path: '/disputes/:id',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const detail = disputeDetailFor(persona.id, scenario, id ?? '');
      return detail === null ? problem(404, 'Dispute not found', id) : { status: 200, body: detail };
    },
  },
  {
    method: 'GET',
    path: '/disputes/:id/timeline',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const entries = disputeTimelineFor(persona.id, scenario, id ?? '');
      return entries === null ? problem(404, 'Dispute not found', id) : page(entries);
    },
  },
  {
    method: 'GET',
    path: '/disputes/:id/evidence',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const evidence = disputeEvidenceFor(persona.id, scenario, id ?? '');
      return evidence === null ? problem(404, 'Dispute not found', id) : page(evidence);
    },
  },
  {
    method: 'GET',
    path: '/disputes/:id/evidence-comparison',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const comparison = evidenceComparisonFor(persona.id, scenario, id ?? '');
      return comparison === null ? problem(404, 'Dispute not found', id) : { status: 200, body: comparison };
    },
  },
  // F-069/F-073 fulfil & payouts
  {
    method: 'GET',
    path: '/me/payouts/summary',
    kind: 'consumer',
    handle: ({ persona }) => ({ status: 200, body: payoutSummaryFor(persona.id) }),
  },
  {
    method: 'GET',
    path: '/me/payouts',
    kind: 'consumer',
    handle: ({ persona }) => page(payoutsFor(persona.id)),
  },
  {
    method: 'GET',
    path: '/trades/:id/ship-options',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const options = shipOptionsFor(persona.id, scenario, id ?? '');
      return options === null
        ? problem(409, 'This trade is not waiting to be shipped', id)
        : { status: 200, body: options };
    },
  },
  // F-069/F-073 deliver & inspect
  {
    method: 'GET',
    path: '/trades/:id/delivery-deadline',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const read = deliveryDeadlineFor(persona.id, scenario, id ?? '');
      return read === null ? problem(404, 'Trade not found', id) : { status: 200, body: read };
    },
  },
  {
    // O2 (F-023, F-068): the superseded terms versions DX-13's comparison is drawn from.
    method: 'GET',
    path: '/trades/:id/terms/versions',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const versions = termsVersionsFor(persona.id, scenario, id ?? '');
      return versions === null ? problem(404, 'Trade not found', id) : page(versions);
    },
  },
  {
    method: 'GET',
    path: '/trades/:id/activity',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }) => {
      const activity = tradeActivityFor(persona.id, scenario, id ?? '');
      return activity === null ? problem(404, 'Trade not found', id) : { status: 200, body: activity };
    },
  },
  {
    method: 'GET',
    path: '/trades/:id/evidence',
    kind: 'consumer',
    handle: ({ persona, scenario }, { id }, query) => {
      const items = tradeEvidenceFor(persona.id, scenario, id ?? '', query.get('event'));
      return items === null ? problem(404, 'Trade not found', id) : page(items);
    },
  },
  {
    method: 'GET',
    path: '/files/:id',
    kind: 'consumer',
    handle: (_identity, { id }) => ({ status: 200, body: fileFor(id ?? '') }),
  },
];

/** Matches a request path against a route's path, where a `:name` segment matches any one segment. */
function matchPath(template: string, actual: string): Params | null {
  const wanted = template.split('/');
  const got = actual.split('/');
  if (wanted.length !== got.length) return null;
  const params: Record<string, string> = {};
  for (const [index, segment] of wanted.entries()) {
    const value = got[index] ?? '';
    if (segment.startsWith(':')) params[segment.slice(1)] = decodeURIComponent(value);
    else if (segment !== value) return null;
  }
  return params;
}

function findRoute(method: string, path: string): { route: Route; params: Params } | null {
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    const params = matchPath(route.path, path);
    if (params !== null) return { route, params };
  }
  return null;
}

const readBody = (request: IncomingMessage): Promise<unknown> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(text === '' ? undefined : (JSON.parse(text) as unknown));
      } catch {
        resolve(undefined);
      }
    });
    request.on('error', () => resolve(undefined));
  });

export interface StandinOptions {
  port: number;
  log?: (line: string) => void;
}

export interface RunningStandin {
  /** The API base the apps are built against, `/v1` included. */
  apiUrl: string;
  close: () => Promise<void>;
}

/** Starts the stand-in. Fixtures are checked first, so a drifted fixture stops the server, not a screen. */
export async function startStandin({
  port,
  log = (line) => process.stdout.write(`${line}\n`),
}: StandinOptions): Promise<RunningStandin> {
  checkFixtures();
  const server: Server = createServer((request, response) => {
    handle(request, response, log).catch((error: unknown) => {
      log(`ERROR ${request.method ?? 'GET'} ${request.url ?? '/'} — ${String(error)}`);
      send(response, problem(500, 'The visual-check stand-in failed on this request'));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, 'localhost', () => resolve());
  });
  // Port 0 asks the OS for a free one, which is how the tests run without colliding with a live stand-in.
  const address = server.address();
  const bound = typeof address === 'object' && address !== null ? address.port : port;
  return {
    apiUrl: `http://localhost:${bound}/v1`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  log: (line: string) => void,
): Promise<void> {
  // The apps call this from their own origin, with credentials, so echo that origin back rather than '*'.
  response.setHeader('Access-Control-Allow-Origin', request.headers.origin ?? '*');
  response.setHeader('Access-Control-Allow-Credentials', 'true');
  response.setHeader(
    'Access-Control-Allow-Headers',
    'authorization, content-type, idempotency-key, x-request-id',
  );
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.setHeader('Vary', 'Origin');

  const method = request.method ?? 'GET';
  if (method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }

  const url = new URL(request.url ?? '/', 'http://localhost');
  const label = `${method} ${url.pathname}`;
  if (url.pathname.startsWith('/socket.io/')) {
    // Realtime is deliberately not served: a stand-in holds no live trade to push. The apps retry quietly.
    log(`NOT SERVED ${label} — realtime is outside the stand-in`);
    send(response, problem(404, 'Realtime is not served by the visual-check stand-in'));
    return;
  }
  if (!url.pathname.startsWith('/v1/')) {
    log(`UNMATCHED ${label} — outside the /v1 base the apps call`);
    send(response, problem(404, 'Not in the visual-check stand-in', label));
    return;
  }
  const path = url.pathname.slice('/v1'.length);
  const found = findRoute(method, path);
  if (found === null) {
    log(`UNMATCHED ${label} — no fixture; add a route in tools/visual-check/src/standin/server.ts`);
    send(response, problem(404, 'Not in the visual-check stand-in', label));
    return;
  }
  const { route, params } = found;

  if (route.kind === 'public') {
    const reply = route.handle(await readBody(request));
    log(`${label} ${reply.status}`);
    send(response, reply);
    return;
  }
  if (route.kind === 'anonymous') {
    const reply = route.handle(params);
    log(`${label} ${reply.status}`);
    send(response, reply);
    return;
  }

  const identity = readBearer(request.headers.authorization);
  if (identity === null) {
    log(`${label} 401 — no bearer token from the stand-in`);
    send(response, problem(401, 'Not signed in'));
    return;
  }
  const wanted = route.kind === 'logistics' ? 'LOGISTICS' : route.kind === 'staff' ? 'STAFF' : 'CONSUMER';
  if (identity.persona.scope !== wanted) {
    log(`${label} 403 — ${identity.persona.id} holds a ${identity.persona.scope} session`);
    send(response, problem(403, 'Wrong scope for this route'));
    return;
  }
  const reply = route.handle(identity, params, url.searchParams);
  log(`${label} ${reply.status} (${identity.persona.id}/${identity.scenario})`);
  send(response, reply);
}

function send(response: ServerResponse, reply: Reply): void {
  response.writeHead(reply.status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(reply.body === undefined ? '' : JSON.stringify(reply.body));
}
