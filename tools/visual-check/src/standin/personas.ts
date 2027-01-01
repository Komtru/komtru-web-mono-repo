// The people a visual check can be signed in as. Every value is fixed — ids, names, facts — so a
// screenshot taken today is comparable with one taken next month. None of them is a real account, and
// none of them carries a credential: the stand-in answers for them, and nothing else does.
import type { SessionScope, ViewerFacts } from '@komtru/shared-types';

export const PERSONA_IDS = [
  'buyer',
  'seller',
  'merchant',
  'staff',
  'courier-admin',
  'courier-operator',
  'park-agent',
] as const;
export type PersonaId = (typeof PERSONA_IDS)[number];

/** The people who sign in to a consumer app. Staff and couriers hold another scope and no consumer account. */
export type ConsumerPersonaId = Exclude<
  PersonaId,
  'staff' | 'courier-admin' | 'courier-operator' | 'park-agent'
>;

/** F-065: the logistics portal's people, members of the fixture courier company. */
export type CourierPersonaId = 'courier-admin' | 'courier-operator';

export interface Persona {
  id: PersonaId;
  /** The `sub` the access token carries, and the digest the sealed session is keyed by. A v7 UUID. */
  userId: string;
  /** The session scope the person signs in to. A consumer app refuses a `STAFF` session, and the reverse. */
  scope: SessionScope;
  displayName: string;
  /** What `GET /me/viewer` answers, and what the session hint seals for the shell. */
  facts: ViewerFacts;
}

/**
 * What a token is answered with. `with-trades` is the person's normal account; `no-trades` is the same
 * person before their first trade, which is the state the empty-state screens (AC1, H-03) are drawn in.
 *
 * The `application-*` scenarios are the merchant application (F-040) in each state the verification
 * screens draw. They keep the person's trades, and set the application the stand-in answers with.
 *
 * `dispute-mediation` and `dispute-decided` (F-032) put the case on the disputed trade in mediation and after a
 * decision, and give the seller's persona the seller side of that trade. They keep the rest of the person's trades.
 * `dispute-returned` (F-033) is the same case settled by agreement as a refund with return (Q10's agreed note), with
 * the buyer's dispute refund processed.
 * `settlement-offer`, `settlement-counter` and `settlement-agreed` (F-034) are the mediation case with the buyer's partial
 * offer open, the seller's counter to it open, and the offer accepted (a MEDIATED decision).
 * `lifecycle` (F-031) adds a proposal the buyer withdrew before any agreement, and a pending request for more inspection
 * time on the seller's trade in inspection.
 */
export const SCENARIO_IDS = [
  'with-trades',
  'no-trades',
  'application-draft',
  'application-in-review',
  'application-changes-requested',
  'application-rejected',
  'application-approved',
  'dispute-mediation',
  'dispute-decided',
  'dispute-returned',
  'settlement-offer',
  'settlement-counter',
  'settlement-agreed',
  'lifecycle',
] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export const PERSONAS: Readonly<Record<PersonaId, Persona>> = {
  buyer: {
    id: 'buyer',
    userId: '0190b0a0-0000-7000-8000-000000000101',
    scope: 'CONSUMER',
    displayName: 'Ada Okafor',
    facts: { hasSold: false, certifiedMerchant: false },
  },
  seller: {
    id: 'seller',
    userId: '0190b0a0-0000-7000-8000-000000000102',
    scope: 'CONSUMER',
    displayName: 'Tunde Bello',
    facts: { hasSold: true, certifiedMerchant: false },
  },
  merchant: {
    id: 'merchant',
    userId: '0190b0a0-0000-7000-8000-000000000103',
    scope: 'CONSUMER',
    displayName: 'Ngozi Eze',
    facts: { hasSold: true, certifiedMerchant: true },
  },
  staff: {
    id: 'staff',
    userId: '0190b0a0-0000-7000-8000-000000000104',
    scope: 'STAFF',
    displayName: 'Sam Adeyemi',
    // Staff have no consumer viewer. The facts are here so the type is whole; no consumer route reads them.
    facts: { hasSold: false, certifiedMerchant: false },
  },
  // F-065: a courier company's admin and operator, signed in to logistics-ops. No consumer route reads
  // their facts either.
  'courier-admin': {
    id: 'courier-admin',
    userId: '0190b0a0-0000-7000-8000-000000000105',
    scope: 'LOGISTICS',
    displayName: 'Chidi Nwosu',
    facts: { hasSold: false, certifiedMerchant: false },
  },
  'courier-operator': {
    id: 'courier-operator',
    userId: '0190b0a0-0000-7000-8000-000000000106',
    scope: 'LOGISTICS',
    displayName: 'Bisi Ade',
    facts: { hasSold: false, certifiedMerchant: false },
  },
  // F-061: a Park Agent, signed in to park-agent-app. A member of the Park company with a hub of their own.
  'park-agent': {
    id: 'park-agent',
    userId: '0190b0a0-0000-7000-8000-000000000107',
    scope: 'LOGISTICS',
    displayName: 'Chidi Okoro',
    facts: { hasSold: false, certifiedMerchant: false },
  },
};

export const isConsumerPersona = (persona: PersonaId): persona is ConsumerPersonaId =>
  PERSONAS[persona].scope === 'CONSUMER';

export const isPersonaId = (value: string): value is PersonaId =>
  (PERSONA_IDS as readonly string[]).includes(value);

export const isScenarioId = (value: string): value is ScenarioId =>
  (SCENARIO_IDS as readonly string[]).includes(value);
