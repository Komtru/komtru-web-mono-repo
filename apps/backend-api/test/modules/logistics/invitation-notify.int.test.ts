// F-065, owner ruling 2026-11-28: an invitee with no Komtru account is sent a "sign up and join" message
// on the channel they were invited by. The real binding, the real catalogue and the real dispatch and
// send job, against a stub SMS provider: the email path is checked up to its queued row only, so no test
// here can reach a live mail provider. Skipped unless KOMTRU_INFRA_TESTS=1.
import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { EventEnvelope } from '@komtru/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NotifyConfig } from '../../../src/config/env.js';
import { BINDINGS } from '../../../src/modules/notify/domain/binding.js';
import { CATALOGUE } from '../../../src/modules/notify/domain/catalogue.js';
import { runSendJob } from '../../../src/modules/notify/jobs/send.job.js';
import { dispatchForEvent } from '../../../src/modules/notify/services/dispatch.service.js';
import { syncCatalogue } from '../../../src/modules/notify/services/sync.service.js';
import { parseInviteContact } from '../../../src/modules/logistics/domain/contact.js';
import { cancelInvitation } from '../../../src/modules/logistics/services/invitation.service.js';
import {
  inviteToCompany,
  type LogisticsCrypto,
} from '../../../src/modules/logistics/services/member.service.js';
import { createEncryption } from '../../../src/platform/crypto/encryption.js';
import { createHmacHasher } from '../../../src/platform/crypto/hmac.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { startStubServer, type StubServer } from '../../support/stub-server.js';
import { testConfig, testLogger } from '../identity/support.js';
import { insertCompany } from './support.js';

const json =
  (body: unknown, status = 200) =>
  (_req: unknown, res: ServerResponse) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

const PHONE = '08031234567';
const PHONE_E164 = '+2348031234567';
const STAFF = { kind: 'STAFF' as const, userId: randomUUID(), ip: null, userAgent: null };

describe.runIf(infraEnabled)('telling an invitee with no account (F-065, owner ruling 2026-11-28)', () => {
  const t = useTestDatabase();
  const appConfig = testConfig();
  const encryption = createEncryption(appConfig);
  const crypto: LogisticsCrypto = {
    hasher: createHmacHasher(appConfig.identity.hmacPepper ?? ''),
    encryption,
  };
  const binding = BINDINGS.find((b) => b.event.eventType === 'logistics.invitation.created')!;
  let stub: StubServer | undefined;

  const notifyConfig = (): NotifyConfig => ({
    defaultLocale: 'en-NG',
    maxAttempts: 5,
    retryBaseDelayMs: 10,
    rateLimitWindowMinutes: 60,
    rateLimitMaxPerWindow: 20,
    smsDryRun: false,
    pushDryRun: true,
    appUrl: 'https://app.test',
    termii: { apiKey: 'key', senderId: 'Komtru', baseUrl: stub?.url ?? '' },
    // No mailjet: an email row here can be dispatched, never sent.
  });

  beforeEach(async () => {
    await syncCatalogue(t.db(), CATALOGUE);
    stub = await startStubServer(json({ message_id: 'tm-1' }));
  });
  afterEach(async () => {
    await stub?.close();
    stub = undefined;
  });

  /** A pending invitation, as the portal or staff onboarding files it, and the event it published. */
  async function invite(contact: { email: string } | { phone: string }) {
    const companyId = await insertCompany(t, 'Swift Couriers');
    const outcome = await t.db().transaction((tx) =>
      inviteToCompany(tx, crypto, {
        companyId,
        role: 'OPERATOR',
        contact: parseInviteContact(contact)!,
        invitedByUserId: null,
        actor: STAFF,
      }),
    );
    if (outcome.outcome !== 'PENDING') throw new Error('expected a pending invitation');
    const { rows } = await t.app().query<{ payload: unknown; event_id: string }>(
      `SELECT payload, event_id FROM platform.outbox
        WHERE event_type = 'logistics.invitation.created' AND aggregate_id = $1`,
      [companyId],
    );
    const event = rows[0]!;
    const envelope: EventEnvelope<unknown> = {
      eventId: event.event_id,
      eventType: 'logistics.invitation.created',
      version: 1,
      occurredAt: new Date().toISOString(),
      actor: { type: 'STAFF', id: STAFF.userId },
      payload: binding.event.payload.parse(event.payload),
    };
    return { companyId, invitationId: outcome.invitation.id, envelope };
  }

  const dispatch = (envelope: EventEnvelope<unknown>) =>
    t.db().transaction((tx) =>
      dispatchForEvent({ config: notifyConfig(), logger: testLogger, encryption: () => encryption }, tx, {
        envelope,
        templateKey: binding.templateKey,
        recipients: binding.recipients(envelope.payload, { appUrl: notifyConfig().appUrl }),
      }),
    );

  const rows = async (invitationId: string) =>
    (
      await t.app().query<{
        id: string;
        user_id: string | null;
        recipient_ref: string | null;
        channel: string;
        status: string;
        rendered_subject: string | null;
        rendered_body: string;
        recipient_masked: string | null;
        failed_reason: string | null;
      }>(
        `SELECT id, user_id, recipient_ref, channel, status, rendered_subject, rendered_body,
                recipient_masked, failed_reason
           FROM notify.notifications WHERE recipient_ref = $1`,
        [`logistics.invitation:${invitationId}`],
      )
    ).rows;

  const send = (notificationId: string) =>
    runSendJob(
      { db: t.db(), config: notifyConfig(), logger: testLogger, encryption: () => encryption },
      { notificationId },
    );

  it('texts a phone invitee a link to sign up, addressed by the invitation and never by a user', async () => {
    const { invitationId, envelope } = await invite({ phone: PHONE });
    const queued = await dispatch(envelope);
    expect(queued).toHaveLength(1);

    const [row] = await rows(invitationId);
    expect(row).toMatchObject({ user_id: null, channel: 'SMS', status: 'QUEUED' });
    expect(row?.rendered_body).toContain('Swift Couriers');
    expect(row?.rendered_body).toContain('https://app.test/signup');
    expect(row?.rendered_body).toContain('this phone number');
    // The row keeps the masked form only; the number is opened from the invitation at send time.
    expect(row?.recipient_masked).not.toContain('8031234567');
    expect(JSON.stringify(row)).not.toContain('8031234567');

    await send(row!.id);
    expect(stub?.hits).toHaveLength(1);
    expect(stub?.hits[0]?.body).toContain(PHONE_E164);
    expect((await rows(invitationId))[0]?.status).toBe('SENT');
  });

  it('emails an email invitee, on email only', async () => {
    const email = `new-${randomUUID().slice(0, 8)}@example.com`;
    const { invitationId, envelope } = await invite({ email });
    await dispatch(envelope);

    const found = await rows(invitationId);
    expect(found.map((row) => row.channel)).toEqual(['EMAIL']);
    expect(found[0]?.rendered_subject).toBe('Swift Couriers invited you to its team on Komtru');
    expect(found[0]?.rendered_body).toContain('this email address');
    expect(found[0]?.rendered_body).not.toContain(email);
  });

  it('writes one row however often the event is redelivered, and charges no per-user cap', async () => {
    const { invitationId, envelope } = await invite({ phone: PHONE });
    await dispatch(envelope);
    expect(await dispatch(envelope)).toEqual([]);
    expect(await rows(invitationId)).toHaveLength(1);
    const { rows: charged } = await t.app().query(`SELECT 1 FROM notify.notification_rate_limits`);
    expect(charged).toHaveLength(0);
  });

  it('sends nothing for an invitation withdrawn before its message was dispatched', async () => {
    const { companyId, invitationId, envelope } = await invite({ phone: PHONE });
    await t.db().transaction((tx) => cancelInvitation(tx, { companyId, invitationId, actor: STAFF }));
    expect(await dispatch(envelope)).toEqual([]);
    expect(await rows(invitationId)).toHaveLength(0);
  });

  it('suppresses, without a provider call, a message whose invitation was withdrawn before it went out', async () => {
    const { companyId, invitationId, envelope } = await invite({ phone: PHONE });
    const [queued] = await dispatch(envelope);
    await t.db().transaction((tx) => cancelInvitation(tx, { companyId, invitationId, actor: STAFF }));

    await send(queued!.notificationId);
    expect(stub?.hits).toHaveLength(0);
    expect((await rows(invitationId))[0]).toMatchObject({
      status: 'SUPPRESSED',
      failed_reason: 'recipient_gone',
    });
  });
});
