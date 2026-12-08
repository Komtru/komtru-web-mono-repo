// Who the harness is allowed to be, and who it is allowed to message.
//
// Staging is live-fire: `MAILJET_SANDBOX=false` since 2026-11-19, so a check that registers, invites or
// notifies sends a real email through Mailjet. Two rules follow, and both are code here rather than
// prose in the runbook:
//
//   1. Every persona address is on `mailinator.com` (see below) or on `komtru.invalid`. Neither can
//      reach a person: `.invalid` is reserved by RFC 2606 and resolves nowhere, and a Mailinator
//      inbox belongs to nobody — it is a throwaway the service empties after a few hours.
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
  /**
   * The ONE address this account carries, in both environments, and the inbox a walk can read.
   *
   * See `SAFE_EMAIL_DOMAIN` for why it is a Mailinator address and why the local part looks like
   * line noise. There is deliberately no per-environment override any more: an address a walk can
   * read has to be the address the account actually holds, or what the walk reads is somebody
   * else's mail.
   */
  email: string;
  phone: string;
  displayName: string;
  app: PersonaApp;
  /** What this persona is for, in one line. */
  role: string;
  /** False until someone has actually provisioned it on staging — see scripts/provision-personas.mjs. */
  provisioned: boolean;
  /**
   * Sign in with the EMAIL rather than the handle, on an app whose profile would use the handle.
   *
   * One persona needs it and the reason is the point of that persona: an account with no handle
   * cannot be identified by one. Everywhere else the handle stays the identifier, because that is
   * what a person types.
   */
  signInWithEmail?: boolean;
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
    /**
     * The opposite of `merchant`, and the state a real applicant is in: the seeder CLEARS any
     * MERCHANT capability, any merchant application and any payout account on this persona, so
     * F-040's walk starts from "never applied" on every run.
     *
     * It is a reset rather than a grant, which is why it is its own flag. `merchant: true` writes
     * the END STATE of an approved application and LOCAL.md is explicit that nothing about the
     * APPLICATION is proven by it. This is the fixture that lets a walk prove it instead.
     */
    merchantApplicant?: boolean;
    /** Leave a contact deliberately unconfirmed, which is the state F-084's email/phone steps need. */
    unverifiedContact?: 'phone' | 'email';
    /**
     * `'unclaimed'`: the account has NEVER had a handle, and the seeder puts it back that way on
     * every run — nulling the handle and deleting the history, so §6.4's 90-day quarantine does
     * not make the walk unrepeatable.
     *
     * It is F-016's fixture and it is the state the whole platform was in: a passport resolves by
     * username, no screen set one, so every account's passport URL was unopenable. A persona that
     * already has a handle cannot walk the screen that claims one.
     */
    handle?: 'unclaimed';
    /** A Park hub and an agent assignment holding these duties. */
    parkAgent?: { hub: string; canReceive: boolean; canInspect: boolean; canRelease: boolean };
    /**
     * `'none'`: the seeder creates NO account for this persona, and DELETES one it finds.
     *
     * The opposite of every other fixture here, and F-065 needs it. Onboarding a logistics company
     * has two outcomes — LINKED, when the point of contact already banks with Komtru, and INVITED,
     * when they do not and a message goes out telling them to sign up. INVITED is the one that
     * sends the email, and it is unreachable with a persona that has an account. On staging this
     * state is had by leaving a persona unprovisioned; locally the seeder has to be told, because
     * otherwise it creates everybody.
     */
    account?: 'none';
  };
}

/**
 * Where every persona's mail goes, and the one domain a walk can actually READ.
 *
 * Two problems were solved by one answer, on the owner's instruction of 2026-12-05.
 *
 * **Paystack refuses a reserved TLD.** `POST https://api.paystack.co/checkout/request_inline`
 * answers `400 "email" must be a valid email` for `komtru.invalid`, and for `.example` and `.test`
 * as well — its validator wants a TLD it recognises. The buyer's primary address is what the
 * platform hands the provider (`charge.service.ts` → `buyerEmail`), so a persona on a reserved TLD
 * can never open a checkout, however verified its seller is. Re-confirmed against the live provider
 * on 2026-12-05 with the test public key: `komtru.invalid` is refused and this domain is accepted
 * ("Transaction initialized").
 *
 * **No walk had ever read an email.** Verification links, OTPs and notifications were unverifiable:
 * `komtru.invalid` resolves nowhere on purpose, so nothing arrives anywhere a check can look. A
 * Mailinator inbox is readable by a browser with no account and no API key (`inbox.ts`), which
 * makes a whole class of assertions possible for the first time.
 *
 * It keeps the rule `assertSafeRecipient` exists for. A Mailinator inbox belongs to NOBODY: it is
 * created by the act of mail arriving, the service deletes public mail after a few hours, and no
 * person is subscribed to it. A walk that mis-addresses a message to one has still messaged nobody.
 *
 * **What it costs, and the mitigation — do not "tidy" these addresses.** Public Mailinator inboxes
 * are world-readable: anyone who knows or can guess the name reads the mail in it, and staging
 * sends real email, so a sign-in link, a verification link or an OTP for a persona would be an
 * account takeover for anyone who guessed `buyer@mailinator.com`. The defence is the only one
 * available — the inbox name is UNGUESSABLE. Each local part carries 24 characters drawn from a
 * 32-symbol alphabet, about 120 bits, generated once and committed so runs are repeatable. They are
 * meant to be unreadable. Renaming one to something friendly hands a stranger the account.
 */
export const SAFE_EMAIL_DOMAIN = 'mailinator.com';
/**
 * RFC 2606's reserved TLD, still admitted by `assertSafeRecipient` and no longer used by a persona.
 *
 * It resolves nowhere, so it is the safest address there is — and useless, for exactly that reason:
 * a payment provider refuses it and no check can read what was sent to it. Kept admitted so that a
 * persona which needs an address that provably cannot be delivered anywhere, to anyone, ever, has
 * one without this file's rule having to be argued again.
 */
export const RESERVED_EMAIL_DOMAIN = 'komtru.invalid';
/**
 * The only domains an address may be on, checked on top of registry membership.
 *
 * Belt and braces, and the braces are the point: before this list existed, `assertSafeRecipient`
 * asked only "is this a registered persona", so one careless edit putting a colleague's real
 * address in the registry would have been admitted by the guard whose whole job is to refuse it.
 */
export const SAFE_EMAIL_DOMAINS: readonly string[] = Object.freeze([
  SAFE_EMAIL_DOMAIN,
  RESERVED_EMAIL_DOMAIN,
]);
/** Ofcom's reserved drama range for London, in E.164. */
export const SAFE_PHONE_PREFIX = '+442079460';

/**
 * The unguessable half of a persona's address: 24 symbols, generated once, never derived.
 *
 * Written out one per persona rather than computed from the id, because a derivation is a recipe
 * and a recipe is guessable. `scripts/new-persona-slug.mjs` is not a thing: generate one with
 * `node -e` and paste it in. Changing one means re-seeding locally and re-provisioning staging.
 */
const inbox = (id: string, slug: string): string => `komtru-${id}-${slug}@${SAFE_EMAIL_DOMAIN}`;

export const PERSONAS: readonly Persona[] = Object.freeze([
  {
    id: 'buyer',
    username: 'stagingcheckbuyer',
    reference: 'KMT-U-QGK77N',
    // The buyer is the one persona that pays, so it is the one persona Paystack's validator sees.
    email: inbox('buyer', 'aiw865hc6xack3keyz7nm8us'),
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
    email: inbox('seller', 'dxe7ym3gwkgzm3yab5i3aqyv'),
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
    email: inbox('merchant', 'zej3sd54f26idxmtic4ic227'),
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
    email: inbox('trustops', 'j42s2t6mig6usmw2zc57dtgi'),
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
    // `logistics.manage` (F-065's console half) is held by SUPER_ADMIN, OPERATIONS_ADMIN and
    // LOGISTICS_OPERATOR, and LOGISTICS_OPERATOR is likewise the narrowest of the three.
    // `KYC_ANALYST` is likewise the narrowest holder of `merchant.application.view` and
    // `.decide` (F-040's console half); the other two are SUPER_ADMIN and OPERATIONS_ADMIN.
    localStaffRoles: ['PARK_OPERATIONS', 'LOGISTICS_OPERATOR', 'KYC_ANALYST'],
    authenticator: true,
  },
  {
    id: 'logistics',
    username: 'stagingcheckcourier',
    reference: 'KMT-U-BJEBMS',
    email: inbox('logistics', 'iaaq67k2z45egmhcupziewhk'),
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
    email: inbox('halfverified', 'bdtacpss44xzb2sj5ibata28'),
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
    id: 'nohandle',
    // The handle this persona does not have. Carried so the registry's shape holds and so the
    // seeder has something to put back if `localState.handle` is ever dropped; the account in the
    // database has `username = NULL` and the walk is what gives it one.
    username: 'stagingchecknohandle',
    email: inbox('nohandle', 'q4m2v8cjx7rptw5nzk3hb69d'),
    phone: `${SAFE_PHONE_PREFIX}108`,
    displayName: 'Staging Check No Handle',
    app: 'app',
    role: 'Has never had a handle. The only persona that can walk F-016’s claim screen.',
    provisioned: false,
    localOnly: true,
    signInWithEmail: true,
    localState: { handle: 'unclaimed' },
  },
  {
    id: 'newlogistics',
    // No handle because there is no account: this persona exists to be INVITED, not to sign in.
    // The username is reserved for the day it ever needs one and is never written anywhere.
    username: 'localchecknewlogistics',
    reference: 'KMT-U-NONE000',
    email: inbox('newlogistics', 'wq8k3nzx6pv2ybm5ctdh7jfr'),
    phone: `${SAFE_PHONE_PREFIX}109`,
    displayName: 'Local Check New Logistics',
    app: 'logistics',
    role: 'The point of contact a TrustOps admin onboards a logistics company around (F-065).',
    provisioned: false,
    localOnly: true,
    // The whole point. See `account: 'none'`.
    localState: { account: 'none' },
  },
  {
    id: 'applicant',
    username: 'localcheckapplicant',
    email: inbox('applicant', 'oy689psi8rnsyirehuagx7vgre'),
    phone: `${SAFE_PHONE_PREFIX}110`,
    displayName: 'Local Check Applicant',
    app: 'app',
    role: 'Identity-verified, and NOT a merchant: the account F-040 applies for certification on.',
    provisioned: false,
    localOnly: true,
    // Level 2 and no capability, which is exactly the state a real applicant is in.
    //
    // It needs its OWN account rather than reusing one. `merchant` already holds the capability, so
    // nothing could be applied for on it; and granting it to `seller` would quietly break F-082,
    // whose whole subject is the ₦2,000,000 daily cap that `sellLimitFor` lifts for an ACTIVE
    // MERCHANT. The certification itself sits ON TOP of level 2
    // (`merchant/domain/evidence.ts`), so the identity half is a prerequisite and not decoration —
    // `Start.tsx` draws "Verify your ID first" and refuses to begin without it.
    localState: { identity: 'IDENTITY_VERIFIED', merchantApplicant: true },
  },
  {
    id: 'parkagent',
    username: 'localcheckparkagent',
    email: inbox('parkagent', 'skadhxz93jez2a5fxajp25kf'),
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
 * The address a persona's account carries, by id, with NO provisioning check.
 *
 * Separate from `personaFor` on purpose. A walk addresses personas it is not signed in as and
 * personas that deliberately have no account — F-065 invites somebody who has never registered,
 * which is the product path it exists to prove — and `personaFor` would refuse both on staging.
 * What this is for is "which inbox, which address", and the safety that matters there is
 * `assertSafeRecipient` and `inboxNameFor`, both of which still run.
 */
export function emailOf(id: string): string {
  const persona = PERSONAS.find((candidate) => candidate.id === id);
  if (!persona) {
    throw new Error(`No persona "${id}". Known personas: ${PERSONA_IDS.join(', ')}.`);
  }
  return persona.email;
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

/** The domain half of an address, lower-cased. `''` when there is no `@`. */
const domainOf = (address: string): string => address.toLowerCase().split('@')[1] ?? '';

/**
 * The gate on anything a walk types into a field that can be messaged.
 *
 * TWO conditions, and a value must satisfy BOTH:
 *
 *   1. It is a registered persona's address or number. This is what stops a walk inventing
 *      `whoever@mailinator.com` and leaving a row on staging that nothing owns — and, now that the
 *      personas are on a real domain, what stops a walk reading an inbox nobody here controls.
 *   2. It is on `SAFE_EMAIL_DOMAINS`, or on the reserved phone range. This is the rule's actual
 *      purpose — a walk can never message a real person — restated so that it does not depend on
 *      the registry being correct. One careless edit putting a colleague's address on a persona
 *      used to defeat this guard entirely; now it is refused by the domain check as well.
 *
 * `mailinator.com` is admitted because it reaches nobody: the inbox belongs to no person, is
 * created by mail arriving, and is emptied by the service after a few hours. What it costs is that
 * the inbox is PUBLIC, which is why the local parts in this file are unguessable and must stay so.
 */
export function assertSafeRecipient(value: string): string {
  const wanted = value.trim().toLowerCase();
  const registered = PERSONAS.some(
    (persona) => persona.email.toLowerCase() === wanted || persona.phone === value.trim(),
  );
  if (wanted.includes('@')) {
    // The domain is checked EVEN FOR a registered address, so that the registry cannot widen this.
    if (registered && SAFE_EMAIL_DOMAINS.includes(domainOf(wanted))) return value.trim();
    throw new UnsafeRecipient(
      `Refusing to address ${wanted}: a walk may only address a registered persona in ` +
        `tools/staging-check/src/personas.ts, on ${SAFE_EMAIL_DOMAINS.join(' or ')}. ` +
        'Staging sends real email, so every other address is refused, however plausible.',
    );
  }
  if (registered && value.trim().startsWith(SAFE_PHONE_PREFIX)) return value.trim();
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
