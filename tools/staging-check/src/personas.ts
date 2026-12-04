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
export type PersonaApp = 'app' | 'ops' | 'logistics' | 'park';

export interface Persona {
  id: string;
  /** The handle, which is also the persona's passport slug. */
  username: string;
  /**
   * The `KMT-U-…` on the account — what the TrustOps console asks a reviewer to type to find a person.
   *
   * A database fact, not a constant: the provisioner prints it on the persona's line, and that is the
   * only way to learn it, because NO CONSUMER SCREEN SHOWS IT. The console's own helper text calls it
   * "the reference on their account", and the account, verification, trust-history and passport screens
   * were all read on 2026-12-04 without finding it anywhere — it surfaces only on the notice a
   * suspended person is shown, which is after the fact. That gap is recorded against F-052.
   *
   * So: if staging's database is ever rebuilt, these change, and the walk that types one fails at the
   * console's "we could not find that person". Re-run the provisioner and copy the new line.
   */
  reference?: string;
  email: string;
  /**
   * The address the LOCAL seeder writes on this account, when it must differ from `email`.
   *
   * Only ever on `SAFE_LOCAL_EMAIL_DOMAIN`, and only where a provider refuses the reserved TLD. See
   * that constant for the whole reason it exists.
   */
  localEmail?: string;
  phone: string;
  displayName: string;
  app: PersonaApp;
  /** What this persona is for, in one line. */
  role: string;
  /** False until someone has actually provisioned it on staging — see scripts/provision-personas.mjs. */
  provisioned: boolean;
  /**
   * Staff roles the provisioner grants this persona, by code from the RBAC catalogue.
   *
   * Deny-by-default is literal in that catalogue, so these are the narrow roles a walk needs rather
   * than SUPER_ADMIN: `DISPUTE_REVIEWER` is the only role holding `dispute.decide`, and
   * `FRAUD_ANALYST` the role holding `risk.resolve`. Neither requires dual approval, which is what
   * makes a fixture grant possible at all.
   */
  staffRoles?: readonly string[];
  /**
   * A logistics company to create and attach this persona to, as a member of the given role.
   *
   * The portal has no sign-up: a logistics operator exists because a company's admin added them.
   * The membership is written as `INVITED`, not `ACTIVE`, so the persona's first sign-in performs
   * the real invitation acceptance rather than skipping it.
   */
  logisticsCompany?: { name: string; role: 'ADMIN' | 'OPERATOR' };
  /**
   * True when the persona must hold a TOTP factor to sign in at all.
   *
   * Only the console: `IDENTITY_STAFF_REQUIRE_MFA=true` on staging and the staff form refuses a
   * session a password alone produced. The seed is the harness's, supplied to the provisioner on
   * stdin beside the password and sealed with the backend's own encryption — so the account really
   * does have an authenticator and the walk really does present a code.
   *
   * Deliberately false everywhere else. A consumer or logistics session demands a factor only from
   * an account that has one, so enrolling one on those personas would create a step to satisfy for
   * no gain.
   */
  authenticator?: boolean;
  /**
   * True for a persona that exists only on a LOCAL stack, and must never be created on a deployment.
   *
   * `--personas-json` — the only thing the staging provisioner ever reads — filters these out, and
   * `personaFor` refuses them outside `--env local`. The reason they exist at all is the reason this
   * whole local environment exists: each one is a state staging cannot honestly be put into. A seller
   * who is really identity-verified needs a KYC provider that can be asked and answered, a certified
   * merchant needs an approved application, and a half-verified account needs a contact left
   * deliberately unconfirmed — all of which a local database and the FAKE KYC adapter give for free,
   * and none of which a deployed box gives without somebody writing a claim nobody checked.
   */
  localOnly?: boolean;
  /**
   * Staff roles the LOCAL seeder grants ON TOP of `staffRoles`. Never granted on a deployment.
   *
   * `PARK_OPERATIONS` is here and not in `staffRoles` on purpose: whether the staging-check staff
   * persona may hold it is an open question for the owner (`docs/manager/RUN_LOG.md`, "Waiting on the
   * owner"), and answering it by editing the list the provisioner reads would be answering it for
   * them. Locally there is no such question — the console, the database and the person at the
   * keyboard are all the same machine.
   */
  localStaffRoles?: readonly string[];
  /**
   * What the LOCAL seeder makes true about this persona in the database, beyond an account.
   *
   * Each one is a state the platform's own code is asked to produce wherever it can: `identity`
   * means the seeder drives the real NIN and liveness endpoints and the real jobs grant level 2.
   * See `tools/staging-check/scripts/seed-local.mjs`, which says for each fixture whether the
   * platform decided it or the seeder asserted it.
   */
  localState?: {
    /** Drive the real verification flow to level 2 (IDENTITY_VERIFIED) against the FAKE KYC adapter. */
    identity?: 'IDENTITY_VERIFIED';
    /** Give the account an ACTIVE MERCHANT capability and a certified storefront. */
    merchant?: boolean;
    /** Leave a contact deliberately unconfirmed, which is the state F-084's email/phone steps need. */
    unverifiedContact?: 'phone' | 'email';
    /** A Park hub and an agent assignment holding these duties. */
    parkAgent?: { hub: string; canReceive: boolean; canInspect: boolean; canRelease: boolean };
  };
}

export const SAFE_EMAIL_DOMAIN = 'komtru.invalid';
/**
 * The address a LOCAL persona's account carries, where `komtru.invalid` cannot be used.
 *
 * There is exactly one reason this exists, and it is a finding rather than a convenience: **Paystack
 * refuses `.invalid`.** `POST https://api.paystack.co/checkout/request_inline` answers
 * `400 "email" must be a valid email` for `komtru.invalid`, and for `.example` and `.test` as well —
 * its validator wants a TLD it recognises. The buyer's primary address is what the platform sends to
 * the provider (`charge.service.ts` → `buyerEmail`), so a persona on a reserved TLD can never open a
 * checkout, however verified its seller is. That is a SECOND gate behind funding, underneath the one
 * §6.3 puts there, and it had never been seen because the first one always fired first.
 *
 * `example.com` is the one reserved name the validator takes. It is RFC 2606 §3's own example domain,
 * reserved by IANA, and it publishes a null MX (`. 0`) — mail addressed to it is refused at the
 * recipient, by design, which is the same guarantee `.invalid` gives by not resolving at all. So the
 * safety rule is not relaxed, it is restated in the only vocabulary the payment provider accepts.
 *
 * It is LOCAL ONLY, and deliberately not applied to the staging registry. Changing what address a
 * deployed account carries means re-provisioning staging and is the owner's call, not this harness's —
 * see the finding recorded against F-024.
 */
export const SAFE_LOCAL_EMAIL_DOMAIN = 'example.com';
/** Ofcom's reserved drama range for London, in E.164. */
export const SAFE_PHONE_PREFIX = '+442079460';

export const PERSONAS: readonly Persona[] = Object.freeze([
  {
    id: 'buyer',
    username: 'stagingcheckbuyer',
    reference: 'KMT-U-QGK77N',
    email: `staging-check-buyer@${SAFE_EMAIL_DOMAIN}`,
    // The buyer is the one persona that pays, so it is the one persona Paystack's validator sees.
    localEmail: `staging-check-buyer@${SAFE_LOCAL_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}101`,
    displayName: 'Staging Check Buyer',
    app: 'app',
    role: 'Buys. The reader in every read-only walk.',
    provisioned: true,
  },
  {
    id: 'seller',
    username: 'stagingcheckseller',
    reference: 'KMT-U-89DCFX',
    email: `staging-check-seller@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}102`,
    displayName: 'Staging Check Seller',
    app: 'app',
    role: 'Sells. The subject of the Trust Passport F-016 reads.',
    provisioned: true,
    // The single highest-leverage fixture on the board, and the one staging cannot have honestly.
    // §6.3 refuses to fund a trade whose SELLER is below level 2, so F-024 and the five features
    // behind it all wait on this row being true somewhere. Locally it is true the way it is true for
    // a real seller: the seeder submits a NIN and a selfie to the platform's own endpoints and the
    // platform's own jobs decide, against the FAKE KYC adapter that development configures.
    localState: { identity: 'IDENTITY_VERIFIED' },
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
    // Merchant certification sits ON TOP of level 2 (`merchant/domain/evidence.ts`), so the identity
    // half is not optional decoration: a capability granted to an unverified account would be a
    // fixture asserting something the platform would never have produced.
    localState: { identity: 'IDENTITY_VERIFIED', merchant: true },
  },
  {
    id: 'trustops',
    username: 'stagingcheckstaff',
    reference: 'KMT-U-PY0XQ3',
    email: `staging-check-staff@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}104`,
    displayName: 'Staging Check TrustOps',
    app: 'ops',
    role: 'Staff. Dispute decisions and the TrustOps console walks.',
    provisioned: true,
    // F-035 needs dispute.view + dispute.decide; F-052 needs risk.view + risk.resolve. Nothing wider:
    // a console persona holding SUPER_ADMIN on staging would be a standing liability for no benefit.
    staffRoles: ['DISPUTE_REVIEWER', 'FRAUD_ANALYST'],
    // Local only; see `localStaffRoles` on the interface. `park.view` and `park.manage` are held by
    // SUPER_ADMIN, OPERATIONS_ADMIN and PARK_OPERATIONS, and PARK_OPERATIONS is the narrowest.
    localStaffRoles: ['PARK_OPERATIONS'],
    authenticator: true,
  },
  {
    id: 'logistics',
    username: 'stagingcheckcourier',
    reference: 'KMT-U-BJEBMS',
    email: `staging-check-logistics@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}105`,
    displayName: 'Staging Check Courier',
    app: 'logistics',
    role: 'Logistics operator, for the partner portal walks.',
    provisioned: true,
    // ADMIN so the team screen draws the invite card and the row controls, which is the half of
    // T-161 an OPERATOR never sees. Never the default company: a member of Komtru Park is refused
    // every team call and bounced out of the portal to park.komtru.com.
    logisticsCompany: { name: 'Staging Check Logistics', role: 'ADMIN' },
  },
  {
    id: 'halfverified',
    username: 'localcheckhalfverified',
    email: `local-check-halfverified@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}106`,
    displayName: 'Local Check Half Verified',
    app: 'app',
    role: 'Email confirmed, phone not. The account F-084’s contact steps are written for.',
    provisioned: false,
    localOnly: true,
    // The state the staging provisioner cannot leave an account in: it verifies both contacts on
    // every persona, which is why F-084's record says its email and phone steps are unreachable.
    // Nothing is faked here — the phone row simply has no `verified_at`, which is what an account
    // that signed up with an email and never confirmed a number actually looks like.
    localState: { unverifiedContact: 'phone' },
  },
  {
    id: 'parkagent',
    username: 'localcheckparkagent',
    email: `local-check-parkagent@${SAFE_EMAIL_DOMAIN}`,
    phone: `${SAFE_PHONE_PREFIX}107`,
    displayName: 'Local Check Park Agent',
    app: 'park',
    role: 'Park agent at a hub, holding receive, inspect and release.',
    provisioned: false,
    localOnly: true,
    localState: {
      parkAgent: {
        hub: 'Local Check Motor Park',
        canReceive: true,
        canInspect: true,
        canRelease: true,
      },
    },
  },
]);

/** The personas a deployment may hold. The staging provisioner is handed this, never `PERSONAS`. */
export const STAGING_PERSONAS: readonly Persona[] = PERSONAS.filter((persona) => persona.localOnly !== true);

export const PERSONA_IDS: readonly string[] = PERSONAS.map((persona) => persona.id);

export class UnsafeRecipient extends Error {}
export class MissingSecret extends Error {}

/**
 * The persona, refused when it cannot exist where the run is pointed.
 *
 * `provisioned` is a fact about STAGING and is checked only there. Locally the seeder is the answer
 * to "does this account exist", it runs in seconds and it is re-runnable, so a missing row is a
 * sign-in failure the operator fixes by running it — not a claim the registry can make in advance.
 */
export function personaFor(id: string, env: 'staging' | 'local' = 'staging'): Persona {
  const persona = PERSONAS.find((candidate) => candidate.id === id);
  if (!persona) throw new Error(`No persona "${id}". Known personas: ${PERSONA_IDS.join(', ')}.`);
  if (env === 'local') return persona;
  if (persona.localOnly === true) {
    throw new Error(
      `Persona "${id}" exists only on a local stack and must never be created on a deployment. ` +
        'Run it with --env local, or pick a persona the staging provisioner knows.',
    );
  }
  if (!persona.provisioned) {
    throw new Error(
      `Persona "${id}" is in the registry but has never been provisioned on staging. ` +
        'Run tools/staging-check/scripts/provision-personas.mjs on the staging host first (see docs/runbooks/staging-check.md).',
    );
  }
  return persona;
}

/**
 * The reference a walk types into the console to name this persona, or a refusal that says what to do.
 *
 * Separate from `personaFor` because a missing reference is a different problem from a missing persona
 * and has a different fix: one needs provisioning, the other needs the reference copied off the
 * provisioner's output into the registry.
 */
export function referenceOf(id: string): string {
  const persona = personaFor(id);
  if (persona.reference === undefined || persona.reference === '') {
    throw new Error(
      `Persona "${id}" has no account reference in the registry, so no walk can name it to staff. ` +
        'Run tools/staging-check/scripts/provision-personas.mjs: it prints "reference KMT-U-…" on the ' +
        "persona's line. Copy that into the registry row (see docs/runbooks/staging-check.md).",
    );
  }
  return persona.reference;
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
    (persona) =>
      persona.email.toLowerCase() === wanted ||
      persona.localEmail?.toLowerCase() === wanted ||
      persona.phone === value.trim(),
  );
  if (known) return value.trim();
  if (wanted.includes('@')) {
    throw new UnsafeRecipient(
      `Refusing to address ${wanted}: it is not a persona in tools/staging-check/src/personas.ts. ` +
        `Staging sends real email, so a walk may only address a registered persona on ${SAFE_EMAIL_DOMAIN} ` +
        `(or, on a local stack, ${SAFE_LOCAL_EMAIL_DOMAIN}).`,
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
