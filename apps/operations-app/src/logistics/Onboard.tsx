'use client';

// OP-69, Onboard a courier partner — as far as the platform actually goes.
//
// The reference draws a six-step gate before a partner is live: an agreement signed, coverage and
// rates entered, five test shipments, a scan-and-webhook check, an agreed claims process and two
// approvers. None of it exists. `POST /admin/logistics/companies` takes a name and one contact,
// creates the company **enabled** and invites that contact as its admin, and that is the whole of
// it. Drawing the checklist would promise a gate nobody is standing at, so the left panel says what
// really happens instead, and the banner says what does not.
import { Banner, Button, Select, TextField } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { Panel } from '../identity/VerificationCase';
import { dayLabel } from './format';
import { logisticsCalls, useLogisticsAction } from './hooks';
import { COMPANIES_HREF, Failure, LINK_BUTTON, LogisticsFrame, companyHref } from './shared';

type Channel = 'EMAIL' | 'PHONE';

const NAME_MIN = 2;
const NAME_MAX = 120;
/** The contract's own floors: an address is at least 3 characters, a number at least 5. */
const CONTACT_MIN: Record<Channel, number> = { EMAIL: 3, PHONE: 5 };

function Form(): React.JSX.Element {
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<Channel>('EMAIL');
  const [contact, setContact] = useState('');
  const run = useLogisticsAction(logisticsCalls.onboard);

  const trimmedName = name.trim();
  const trimmedContact = contact.trim();
  const complete =
    trimmedName.length >= NAME_MIN &&
    trimmedName.length <= NAME_MAX &&
    trimmedContact.length >= CONTACT_MIN[channel];

  const submit = (): void => {
    run.mutate({
      name: trimmedName,
      initialPoc: channel === 'EMAIL' ? { email: trimmedContact } : { phone: trimmedContact },
    });
  };

  const done = run.data;

  return (
    <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
      <Panel heading="What onboarding does">
        <ol className="m-0 list-none p-0 text-[12.5px]">
          {[
            ['Creates the company', 'Enabled from the moment it is created.'],
            [
              'Invites one point of contact as its admin',
              'If that email or phone already belongs to a Komtru account, it is linked straight away. If not, an invitation waits for them to sign up.',
            ],
            [
              'Nothing else',
              'No coverage, no rates, no test shipments. The company’s own admin adds its people in the partner portal.',
            ],
          ].map(([title, body]) => (
            <li
              key={title}
              className="border-t border-solid border-border-hairline py-[9px] first:border-t-0"
            >
              <b>{title}</b>
              <p className="my-[3px] text-slate">{body}</p>
            </li>
          ))}
        </ol>
      </Panel>
      <Panel heading="Company">
        <TextField
          label="Company name"
          value={name}
          maxLength={NAME_MAX}
          onChange={(event) => setName(event.target.value)}
        />
        <Select
          label="Reach them by"
          value={channel}
          onChange={(event) => setChannel(event.target.value as Channel)}
          options={[
            { value: 'EMAIL', label: 'Email' },
            { value: 'PHONE', label: 'Phone' },
          ]}
        />
        {channel === 'EMAIL' ? (
          <TextField
            key="email"
            label="Email address"
            type="email"
            value={contact}
            onChange={(event) => setContact(event.target.value)}
          />
        ) : (
          <TextField
            key="phone"
            label="Phone number"
            type="tel"
            value={contact}
            onChange={(event) => setContact(event.target.value)}
          />
        )}
        <Banner tone="info" className="mt-[10px]">
          The company is enabled the moment it is created, so a seller can pick it as soon as its contact
          signs in. There is no test-shipment stage and no second approver: the platform does not have one.
        </Banner>
        <Button type="button" disabled={!complete || run.isPending} onClick={submit} className="mt-[12px]">
          Onboard the company
        </Button>
        {done !== undefined && (
          <>
            <Banner tone="info" className="mt-[12px]">
              {done.outcome === 'LINKED'
                ? `${done.company.name} is onboarded. ${done.member.contactMasked ?? 'That contact'} already has a Komtru account and is now this company’s admin.`
                : `${done.company.name} is onboarded. We have sent an invitation to ${done.invitation.contactMasked}; it expires on ${dayLabel(done.invitation.expiresAt)}. Until they accept it, the company has nobody in the portal.`}
            </Banner>
            <Link
              href={companyHref(done.company.id)}
              className={`${LINK_BUTTON} mt-[10px]`}
              aria-label={`Open ${done.company.name}`}
            >
              Open {done.company.name}
            </Link>
          </>
        )}
        <Failure error={run.error} what="onboard this company" />
      </Panel>
    </div>
  );
}

export function OnboardLogisticsCompany(): React.JSX.Element {
  return (
    <LogisticsFrame
      tab="companies"
      title="Onboard a company"
      description="A name and one point of contact. Everything else about the company is its own admin’s to set up, in the partner portal."
      actions={
        <Link href={COMPANIES_HREF} className={LINK_BUTTON}>
          All companies
        </Link>
      }
    >
      <Form />
    </LogisticsFrame>
  );
}
