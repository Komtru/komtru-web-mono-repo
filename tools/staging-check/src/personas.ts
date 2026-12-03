// Who the harness is allowed to be, and who it is allowed to message.
//
// Staging is live-fire: `MAILJET_SANDBOX=false` since 2026-11-19, so a check that registers, invites or
// notifies sends a real email through Mailjet. Two rules follow, and both are code here rather than
// prose in the runbook:
//
//   1. Every persona address is on `komtru.invalid`. `.invalid` is reserved by RFC 2606 and resolves
//      nowhere, so a message addressed to a persona cannot reach a person, however the backend sends it.
//   2. Every persona number is in `+44 20 7946 0xxx`, Ofcom's reserved drama range, which is never
//      allocated to a subscriber — and is a landline, so an SMS to it reaches nothing even if it were.
//      `NOTIFY_SMS_DRY_RUN=true` on staging today, but a walk must stay safe the day it is not.
//      Not the better-known `+44 7700 900xxx` mobile drama range: libphonenumber-js rejects it as
//      invalid, so `normalisePhone` returns null and the backend will not store it.
//
// `assertSafeRecipient` is what a walk calls before it types an address into a field. A walk may never
// address anything outside this registry — not the owner's inbox, not a colleague's, not a throwaway.
//
// No password is here. The secret comes from the environment (`KOMTRU_STAGING_CHECK_PASSWORD`), which
// in this project lives in the git-ignored `docs/specs/backend-apis.env`.

/** The app a persona signs in to. Matches a `Target.id`. */
export type PersonaApp = 'app' | 'ops' | 'logistics';

export interface Persona {
  id: string;
  /** The handle, which is also the persona's passport slug. */
  username: string;
  email: string;
  phone: string;
  displayName: string;
  app: PersonaApp;
  /** What this persona is for, in one line. */
  role: string;
  /** False until someone has actually provisioned it on staging — see scripts/provision-personas.mjs. */
  provisioned: boolean;
}

export const SAFE_EMAIL_DOMAIN = 'komtru.invalid';
/** Ofcom's reserved drama range for London, in E.164. */
export const SAFE_PHONE_PREFIX = '+442079460';

export const PERSONAS: readonly Persona[] = Object.freeze([
  {
    id: 'buyer',
    username: 'stagingcheckbuyer',
    email: `staging-check-buyer@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}101`,
    displayName: 'Staging Check Buyer',
    app: 'app',
    role: 'Buys. The reader in every read-only walk.',
    provisioned: true,
  },
  {
    id: 'seller',
    username: 'stagingcheckseller',
    email: `staging-check-seller@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}102`,
    displayName: 'Staging Check Seller',
    app: 'app',
    role: 'Sells. The subject of the Trust Passport F-016 reads.',
    provisioned: true,
  },
  {
    id: 'merchant',
    username: 'stagingcheckmerchant',
    email: `staging-check-merchant@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}103`,
    displayName: 'Staging Check Merchant',
    app: 'app',
    role: 'Certified merchant, for storefront and merchant-application walks.',
    provisioned: false,
  },
  {
    id: 'trustops',
    username: 'stagingcheckstaff',
    email: `staging-check-staff@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}104`,
    displayName: 'Staging Check TrustOps',
    app: 'ops',
    role: 'Staff. Dispute decisions and the TrustOps console walks.',
    provisioned: false,
  },
  {
    id: 'logistics',
    username: 'stagingcheckcourier',
    email: `staging-check-logistics@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}105`,
    displayName: 'Staging Check Courier',
    app: 'logistics',
    role: 'Logistics operator, for the partner portal walks.',
    provisioned: false,
  },
]);

export const PERSONA_IDS: readonly string[] = PERSONAS.map((persona) => persona.id);

export class UnsafeRecipient extends Error {}
export class MissingSecret extends Error {}

export function personaFor(id: string): Persona {
  const persona = PERSONAS.find((candidate) => candidate.id === id);
  if (!persona) throw new Error(`No persona "${id}". Known personas: ${PERSONA_IDS.join(', ')}.`);
  if (!persona.provisioned) {
    throw new Error(
      `Persona "${id}" is in the registry but has never been provisioned on staging. ` +
        'Run tools/staging-check/scripts/provision-personas.mjs on the staging host first (see docs/runbooks/staging-check.md).',
    );
  }
  return persona;
}

/**
 * The gate on anything a walk types into a field that can be messaged.
 *
 * Both halves matter. The domain and prefix rules stop a typo reaching a real mailbox; the registry
 * membership check stops a walk inventing `staging-check-whoever@komtru.invalid` and leaving a row on
 * staging that nothing owns.
 */
export function assertSafeRecipient(value: string): string {
  const wanted = value.trim().toLowerCase();
  const known = PERSONAS.some(
    (persona) => persona.email.toLowerCase() === wanted || persona.phone === value.trim(),
  );
  if (known) return value.trim();
  if (wanted.includes('@')) {
    throw new UnsafeRecipient(
      `Refusing to address ${wanted}: it is not a persona in tools/staging-check/src/personas.ts. ` +
        `Staging sends real email, so a walk may only address a registered persona on ${SAFE_EMAIL_DOMAIN}.`,
    );
  }
  throw new UnsafeRecipient(
    `Refusing to address ${value.trim()}: it is not a persona number. ` +
      `A walk may only use the registered numbers on ${SAFE_PHONE_PREFIX}.`,
  );
}

/** The shared secret, per persona if one is set. Read at the moment of use, never stored or logged. */
export function passwordFor(persona: Persona, env: NodeJS.ProcessEnv = process.env): string {
  const specific = env[`KOMTRU_STAGING_CHECK_PASSWORD_${persona.id.toUpperCase()}`];
  const shared = env.KOMTRU_STAGING_CHECK_PASSWORD;
  const secret = specific ?? shared;
  if (secret === undefined || secret === '') {
    throw new MissingSecret(
      'KOMTRU_STAGING_CHECK_PASSWORD is not set. The persona passwords are not in the repository: ' +
        'export it from docs/specs/backend-apis.env (git-ignored) before running a check.',
    );
  }
  return secret;
}
