// The content this build ships (M11 D5).
//
// WHERE TEMPLATES LIVE, and why it is two places: the database is what a send renders from, so ops
// can ship a copy change as a new row without a deploy; this file is the default content, synced
// into the database at boot and never stamped over an existing row (services/sync.service.ts). A
// copy change here is therefore a NEW `version`, which is also what `PUT
// /admin/notification-templates/:key` will do.
//
// Everything here is parsed by zod at module load, so a malformed template cannot be imported at
// all, and checked by assertCatalogueIntegrity() before the module starts, so a template that asks
// for a variable no binding supplies stops the process at boot rather than at 2am.
//
// Every later module ticket adds its own templates and mappings to this file.
import { TRADE_NOTIFICATION_PLANS } from '../../trades/index.js';
import { tradeTemplates } from './tradeCatalogue.js';
import { mappingSchema, placeholders, templateSchema } from './template.js';
import type { NotificationMapping, NotificationTemplate } from './template.js';

export interface NotificationCatalogue {
  templates: NotificationTemplate[];
  mappings: NotificationMapping[];
}

/**
 * M1's four security notifications (ticket T-045). All `SECURITY` and all security-critical: a user
 * cannot opt out of being told their password changed, and a cap must never swallow an OTP.
 *
 * The mappings name the events T-031 and T-034 will publish. They are inert until a binding exists
 * (domain/binding.ts), which is the point: the copy is reviewable now, and the identity ticket adds
 * only the code that pulls a recipient and the variables out of its own payload.
 */
const IDENTITY_TEMPLATES: unknown[] = [
  {
    templateKey: 'identity.otp.requested',
    channel: 'SMS',
    category: 'SECURITY',
    body: 'Komtru: {{code}} is your {{purpose}} code. It expires in {{expiresInMinutes}} minutes. Never share it.',
    variables: ['code', 'purpose', 'expiresInMinutes'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.otp.requested',
    channel: 'EMAIL',
    category: 'SECURITY',
    subject: 'Your Komtru {{purpose}} code',
    body: '{{code}} is your Komtru {{purpose}} code. It expires in {{expiresInMinutes}} minutes.\n\nIf you did not ask for this code, change your password and contact support.',
    variables: ['code', 'purpose', 'expiresInMinutes'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.device.new_sign_in',
    channel: 'EMAIL',
    category: 'SECURITY',
    subject: 'New sign-in to your Komtru account',
    body: 'Your Komtru account was signed in on {{deviceLabel}} from {{location}} at {{signedInAt}}.\n\nIf this was not you, sign out of every device from Security settings and change your password now.',
    variables: ['deviceLabel', 'location', 'signedInAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.device.new_sign_in',
    channel: 'PUSH',
    category: 'SECURITY',
    body: 'New sign-in on {{deviceLabel}} from {{location}}. Not you? Secure your account now.',
    variables: ['deviceLabel', 'location'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.device.new_sign_in',
    channel: 'IN_APP',
    category: 'SECURITY',
    body: 'New sign-in on {{deviceLabel}} from {{location}} at {{signedInAt}}.',
    variables: ['deviceLabel', 'location', 'signedInAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.password.changed',
    channel: 'EMAIL',
    category: 'SECURITY',
    subject: 'Your Komtru password was changed',
    body: 'Your Komtru password was changed at {{changedAt}}.\n\nIf this was not you, contact support immediately: whoever changed it can now sign in as you.',
    variables: ['changedAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.password.changed',
    channel: 'PUSH',
    category: 'SECURITY',
    body: 'Your Komtru password was changed at {{changedAt}}. Not you? Contact support.',
    variables: ['changedAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.password.changed',
    channel: 'IN_APP',
    category: 'SECURITY',
    body: 'Your password was changed at {{changedAt}}.',
    variables: ['changedAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.session.reuse_detected',
    channel: 'SMS',
    category: 'SECURITY',
    body: 'Komtru: we signed you out everywhere at {{detectedAt}} after suspicious activity. Sign in again to continue.',
    variables: ['detectedAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.session.reuse_detected',
    channel: 'EMAIL',
    category: 'SECURITY',
    subject: 'We signed you out of Komtru for your security',
    body: 'We detected a sign-in token being reused at {{detectedAt}}, which usually means it was stolen, so we ended every session on your account.\n\nSign in again, and change your password if you did not recognise the last sign-in.',
    variables: ['detectedAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.session.reuse_detected',
    channel: 'IN_APP',
    category: 'SECURITY',
    body: 'Every session was ended at {{detectedAt}} after a sign-in token was reused.',
    variables: ['detectedAt'],
    isSecurityCritical: true,
  },
  // F-045 (SP-M05): moving to a new phone number. The code goes to the NEW number; the notice to the OLD one, the email
  // and the app, once it has changed. Both are security critical: a cap must never swallow either.
  {
    templateKey: 'identity.phone_change.code',
    channel: 'SMS',
    category: 'SECURITY',
    body: 'Komtru: {{code}} confirms this number for your account. It expires in {{expiresInMinutes}} minutes. Never share it.',
    variables: ['code', 'expiresInMinutes'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.phone.changed',
    channel: 'SMS',
    category: 'SECURITY',
    body: 'Komtru: the phone number on your account was changed to {{newNumber}} at {{changedAt}}. Not you? Contact support now.',
    variables: ['newNumber', 'changedAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.phone.changed',
    channel: 'EMAIL',
    category: 'SECURITY',
    subject: 'The phone number on your Komtru account was changed',
    body: 'The phone number on your Komtru account was changed to {{newNumber}} at {{changedAt}}.\n\nIf this was not you, contact support immediately: whoever changed it can now receive your codes.\n\nIf you signed in with text-message codes, that method was switched off and needs setting up again on the new number, in Security. If that left you with no second factor, your printed backup codes were switched off too.',
    variables: ['newNumber', 'changedAt'],
    isSecurityCritical: true,
  },
  {
    templateKey: 'identity.phone.changed',
    channel: 'IN_APP',
    category: 'SECURITY',
    body: 'Your phone number was changed to {{newNumber}} at {{changedAt}}. Text-message codes and, if they were your only second factor, backup codes need setting up again.',
    variables: ['newNumber', 'changedAt'],
    isSecurityCritical: true,
  },
];

const IDENTITY_MAPPINGS: unknown[] = [
  { eventName: 'identity.otp.requested', templateKey: 'identity.otp.requested' },
  { eventName: 'identity.device.signed_in', templateKey: 'identity.device.new_sign_in' },
  { eventName: 'identity.password.changed', templateKey: 'identity.password.changed' },
  { eventName: 'identity.session.reuse_detected', templateKey: 'identity.session.reuse_detected' },
  { eventName: 'identity.phone_change.code_requested', templateKey: 'identity.phone_change.code' },
  { eventName: 'identity.phone.changed', templateKey: 'identity.phone.changed' },
];

/**
 * T-046: the outcome of a "My city isn't listed" request. One template, because the three outcomes
 * (added, merged into an existing city, rejected) differ only in the sentence the binding renders
 * into `outcomeLine`: a template has no conditionals (M11 D5). An ACCOUNT notification, so a user can
 * opt out of it; nothing about it is security critical.
 */
const GEO_TEMPLATES: unknown[] = [
  {
    templateKey: 'geo.city_request.decided',
    channel: 'IN_APP',
    category: 'ACCOUNT',
    body: 'Your request for {{requestedName}} in {{stateName}}: {{outcomeLine}}',
    variables: ['requestedName', 'stateName', 'outcomeLine'],
  },
  {
    templateKey: 'geo.city_request.decided',
    channel: 'EMAIL',
    category: 'ACCOUNT',
    subject: 'An update on your Komtru city request',
    body: 'You asked us to add {{requestedName}} in {{stateName}}.\n\n{{outcomeLine}}',
    variables: ['requestedName', 'stateName', 'outcomeLine'],
  },
];

const GEO_MAPPINGS: unknown[] = [
  { eventName: 'geo.city_request.decided', templateKey: 'geo.city_request.decided' },
];

/**
 * T-055: the outcome of a merchant application. One template for the three outcomes (approved, changes
 * requested, rejected): they differ only in the sentence the binding renders into `outcomeLine`, because
 * a template has no conditionals (M11 D5). An ACCOUNT notification, so a user can opt out of it.
 */
const MERCHANT_TEMPLATES: unknown[] = [
  {
    templateKey: 'merchant.application.decided',
    channel: 'IN_APP',
    category: 'ACCOUNT',
    body: 'Your merchant application: {{outcomeLine}}',
    variables: ['outcomeLine'],
  },
  {
    templateKey: 'merchant.application.decided',
    channel: 'EMAIL',
    category: 'ACCOUNT',
    subject: 'An update on your Komtru merchant application',
    body: 'We have reviewed your merchant application.\n\n{{outcomeLine}}',
    variables: ['outcomeLine'],
  },
];

const MERCHANT_MAPPINGS: unknown[] = [
  { eventName: 'merchant.application.decided', templateKey: 'merchant.application.decided' },
];

/**
 * T-091: the outcome of a Park hub application, in the merchant application's shape: one template for the
 * three outcomes, which differ only in the sentence the binding renders into `outcomeLine`.
 */
const PARK_TEMPLATES: unknown[] = [
  {
    templateKey: 'park.application.decided',
    channel: 'IN_APP',
    category: 'ACCOUNT',
    body: 'Your Park hub application: {{outcomeLine}}',
    variables: ['outcomeLine'],
  },
  {
    templateKey: 'park.application.decided',
    channel: 'EMAIL',
    category: 'ACCOUNT',
    subject: 'An update on your Komtru Park hub application',
    body: 'We have reviewed your Park hub application.\n\n{{outcomeLine}}',
    variables: ['outcomeLine'],
  },
  // T-094: the parcel is at the hub the buyer collects from. The hub address and the cash-fee notice
  // (cash to the agent at pickup, not through Komtru) are the whole point of it (design §7.7). The notice
  // text is rendered from the fee file by the park module, never written here.
  ...(['IN_APP', 'PUSH'] as const).map((channel) => ({
    templateKey: 'park.parcel.arrived',
    channel,
    category: 'TRADE',
    body: 'Trade {{tradeCode}} has arrived at {{hubName}}, {{hubAddress}}. Bring your pickup PIN. {{feeNotice}} {{link}}',
    variables: ['tradeCode', 'hubName', 'hubAddress', 'feeNotice', 'link'],
  })),
  {
    templateKey: 'park.parcel.arrived',
    channel: 'EMAIL',
    category: 'TRADE',
    subject: 'Your parcel for trade {{tradeCode}} is at the hub',
    body: 'Your parcel for trade {{tradeCode}} has arrived at {{hubName}}.\n\nCollect it at: {{hubAddress}}\n\nBring your pickup PIN from the trade. {{feeNotice}}\n\nOpen the trade: {{link}}',
    variables: ['tradeCode', 'hubName', 'hubAddress', 'feeNotice', 'link'],
  },
];

const PARK_MAPPINGS: unknown[] = [
  { eventName: 'park.application.decided', templateKey: 'park.application.decided' },
  { eventName: 'park.parcel.received', templateKey: 'park.parcel.arrived' },
];

/**
 * T-086 (closes m2 §13.5): a person was added to a logistics company's team. One template for both
 * ways it happens — their address already belonged to a verified account, or they just verified it
 * after being invited — because in both they now hold an INVITED membership and their first sign-in
 * to the portal is what accepts it. Sent to the invitee's own account, so never to an unproven address.
 * The one exception is the last template: an invitee with no account at all.
 */
const LOGISTICS_TEMPLATES: unknown[] = [
  {
    templateKey: 'logistics.member.invited',
    channel: 'IN_APP',
    category: 'ACCOUNT',
    body: 'You were added to {{companyName}} as {{roleLabel}}. Sign in to the Komtru logistics portal to start.',
    variables: ['companyName', 'roleLabel'],
  },
  {
    templateKey: 'logistics.member.invited',
    channel: 'EMAIL',
    category: 'ACCOUNT',
    subject: 'You were added to {{companyName}} on Komtru',
    body: '{{companyName}} added you to its team on Komtru as {{roleLabel}}.\n\nSign in to the Komtru logistics portal with your usual Komtru email or phone and password. Your first sign-in accepts the invitation.\n\nIf you were not expecting this, you can ignore it: nothing changes until you sign in.',
    variables: ['companyName', 'roleLabel'],
  },
  {
    templateKey: 'logistics.member.invited',
    channel: 'SMS',
    category: 'ACCOUNT',
    body: 'Komtru: {{companyName}} added you to its team as {{roleLabel}}. Sign in to the Komtru logistics portal with your Komtru account to accept.',
    variables: ['companyName', 'roleLabel'],
  },
  // F-065 (owner, 2026-11-28): the invitee has NO Komtru account, so this goes to the address they
  // were invited by (an address recipient, domain/address.ts), on that one channel. It has to say
  // which address to sign up with: only signing up with that same one joins them to the team.
  {
    templateKey: 'logistics.invitation.created',
    channel: 'EMAIL',
    category: 'ACCOUNT',
    subject: '{{companyName}} invited you to its team on Komtru',
    body: '{{companyName}} invited you to join its team on Komtru as {{roleLabel}}.\n\nTo join, create your Komtru account with {{contactLabel}}: {{link}}\n\nOnce you have signed up, sign in to the Komtru logistics portal with the same account.\n\nIf you were not expecting this, you can ignore it: nothing happens unless you sign up.',
    variables: ['companyName', 'roleLabel', 'contactLabel', 'link'],
  },
  {
    templateKey: 'logistics.invitation.created',
    channel: 'SMS',
    category: 'ACCOUNT',
    body: 'Komtru: {{companyName}} invited you to its team as {{roleLabel}}. Sign up with {{contactLabel}} to join: {{link}}',
    variables: ['companyName', 'roleLabel', 'contactLabel', 'link'],
  },
  // T-087 (m2 §6, confirmed by the owner): "if a logistics company refuses a request, it should
  // bounce back to the seller to use another vendor". This is the bounce. It names the reason the
  // company gave, because a seller choosing again needs to know whether to try a different
  // company or fix something about the parcel, and it says in as many words that their own
  // arrangement is still available (m2 §10 keeps it permanently).
  {
    templateKey: 'logistics.package.rejected',
    channel: 'IN_APP',
    category: 'TRADE',
    body: '{{companyName}} cannot take the shipment for {{tradeCode}}: {{reason}}. Choose another company, or arrange your own shipping.',
    variables: ['companyName', 'tradeCode', 'reason'],
  },
  {
    templateKey: 'logistics.package.rejected',
    channel: 'EMAIL',
    category: 'TRADE',
    subject: '{{companyName}} cannot ship {{tradeCode}}',
    body: '{{companyName}} has declined the shipment request for your trade {{tradeCode}}.\n\nThe reason they gave: {{reason}}\n\nNothing has gone wrong with the trade, and the buyer\u2019s money is still protected. Open the trade and choose how to ship: another logistics company, Park Hub Transit where it is available, or your own arrangement.\n\n{{link}}',
    variables: ['companyName', 'tradeCode', 'reason', 'link'],
  },
  {
    templateKey: 'logistics.package.rejected',
    channel: 'SMS',
    category: 'TRADE',
    body: 'Komtru: {{companyName}} declined the shipment for {{tradeCode}} ({{reason}}). Open the trade to choose another way to ship.',
    variables: ['companyName', 'tradeCode', 'reason'],
  },
];

const LOGISTICS_MAPPINGS: unknown[] = [
  { eventName: 'logistics.member.invited', templateKey: 'logistics.member.invited' },
  { eventName: 'logistics.invitation.created', templateKey: 'logistics.invitation.created' },
  { eventName: 'logistics.package.rejected', templateKey: 'logistics.package.rejected' },
];

/**
 * T-068: every trade notification. The copy is in `tradeCatalogue.ts`; the mappings come from the
 * trades module's plans, which are what say which event sends which key.
 */
const TRADE_MAPPINGS: unknown[] = TRADE_NOTIFICATION_PLANS.map((plan) => ({
  eventName: plan.event.eventType,
  templateKey: plan.templateKey,
}));

export const CATALOGUE: NotificationCatalogue = {
  templates: [
    ...IDENTITY_TEMPLATES,
    ...GEO_TEMPLATES,
    ...MERCHANT_TEMPLATES,
    ...PARK_TEMPLATES,
    ...LOGISTICS_TEMPLATES,
    ...tradeTemplates(),
  ].map((t) => templateSchema.parse(t)),
  mappings: [
    ...IDENTITY_MAPPINGS,
    ...GEO_MAPPINGS,
    ...MERCHANT_MAPPINGS,
    ...PARK_MAPPINGS,
    ...LOGISTICS_MAPPINGS,
    ...TRADE_MAPPINGS,
  ].map((m) => mappingSchema.parse(m)),
};

const sameSet = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((value) => b.includes(value));

/**
 * Throws ONE error naming every problem, so a boot failure is fixed in one pass rather than five
 * restarts. Called by the module's start() before anything is synced or subscribed.
 */
export function assertCatalogueIntegrity(catalogue: NotificationCatalogue, defaultLocale: string): void {
  const problems: string[] = [];
  const seen = new Set<string>();
  const keys = new Set(catalogue.templates.map((t) => t.templateKey));
  const keysInDefaultLocale = new Set(
    catalogue.templates.filter((t) => t.locale === defaultLocale).map((t) => t.templateKey),
  );

  for (const template of catalogue.templates) {
    const label = `${template.templateKey} (${template.channel}, ${template.locale} v${template.version})`;
    const identity = `${template.templateKey}|${template.channel}|${template.locale}|${template.version}`;
    if (seen.has(identity)) problems.push(`${label}: duplicate template`);
    seen.add(identity);

    const used = placeholders(template.body, template.subject);
    if (!sameSet(used, template.variables)) {
      problems.push(
        `${label}: body uses [${used.join(', ')}] but declares [${template.variables.join(', ')}]`,
      );
    }
    if (template.category === 'SECURITY' && !template.isSecurityCritical) {
      problems.push(`${label}: a SECURITY template must be security critical (M11 D2)`);
    }
  }

  for (const key of keys) {
    if (!keysInDefaultLocale.has(key)) {
      problems.push(`${key}: no template in the default locale '${defaultLocale}'`);
    }
  }

  for (const mapping of catalogue.mappings) {
    if (!keys.has(mapping.templateKey)) {
      problems.push(`${mapping.eventName} -> ${mapping.templateKey}: no template with that key`);
    }
  }

  if (problems.length) {
    throw new Error(
      `notify: the template catalogue has ${problems.length} problem(s):\n  ${problems.join('\n  ')}`,
    );
  }
}
