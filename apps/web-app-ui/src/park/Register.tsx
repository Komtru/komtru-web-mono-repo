'use client';

import type { ParkApplication } from '@komtru/api-client';
import { useCities, useMyParkApplication, useSaveParkDraft, useStates } from '@komtru/api-client/react';
import { Banner, Button, EmptyState, RiskBanner, ScreenColumn, Select, TextField } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LoadProblem, Loading } from '../account/states';
import { ParkFrame } from './Frame';
import {
  ACCOUNT_HREF,
  APPLICATION_HREF,
  CHANGES_HREF,
  PHONE_PATTERN,
  STEP_HREF,
  phaseOf,
  registerComplete,
  stepBody,
  valuesFrom,
  type ParkValues,
} from './rules';

/**
 * PH1 (T-130): "Register a Park Hub", the first of the five steps. A person whose application is already with
 * TrustOps is sent on to its status rather than shown an empty form, and an approved agent is told their hub is live.
 *
 * The reference draws a motor-park picker ("God is Good Motors, Change park affiliation"). Parks are not a catalogue
 * yet, so the park is typed as a name: a deviation, see docs/ui-review/T-130.
 */
export function ParkRegister({ parkUrl }: { parkUrl: string }): React.JSX.Element {
  const application = useMyParkApplication();
  const states = useStates();

  if (application.isPending || states.isPending) {
    return (
      <ParkFrame title="Register Hub" step={1} backHref={ACCOUNT_HREF} action={null}>
        <Loading label="Loading your application" lines={4} />
      </ParkFrame>
    );
  }
  if (application.data === undefined || states.data === undefined) {
    return (
      <ParkFrame title="Register Hub" step={1} backHref={ACCOUNT_HREF} action={null}>
        <LoadProblem
          what="your application"
          onRetry={() => {
            void application.refetch();
            void states.refetch();
          }}
        />
      </ParkFrame>
    );
  }
  const phase = phaseOf(application.data);
  if (phase === 'IN_REVIEW' || phase === 'CHANGES_REQUESTED' || phase === 'REJECTED') {
    return (
      <ScreenColumn>
        <EmptyState
          title="You’ve already applied"
          body="Your hub application is with TrustOps. You can see where it stands."
          action={
            <Button asChild>
              <a href={phase === 'CHANGES_REQUESTED' ? CHANGES_HREF : APPLICATION_HREF}>
                See your application
              </a>
            </Button>
          }
        />
      </ScreenColumn>
    );
  }
  if (phase === 'APPROVED') {
    return (
      <ScreenColumn>
        <EmptyState
          title="Your hub is live"
          body="Your application was approved. Log arrivals, inspect and release parcels from the Park Agent app."
          action={
            <Button asChild>
              <a href={parkUrl}>Open the Park Agent app</a>
            </Button>
          }
        />
      </ScreenColumn>
    );
  }
  return <RegisterForm application={application.data} states={states.data} />;
}

function RegisterForm({
  application,
  states,
}: {
  application: ParkApplication | null;
  states: { id: string; name: string }[];
}): React.JSX.Element {
  const router = useRouter();
  const save = useSaveParkDraft();
  const [values, setValues] = useState<ParkValues>(valuesFrom(application));
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const cities = useCities(values.stateId === '' ? null : values.stateId);
  const ready = registerComplete(values) && !save.isPending;
  const phoneWrong = values.contactPhone.trim() !== '' && !PHONE_PATTERN.test(values.contactPhone.trim());

  const set = <K extends keyof ParkValues>(key: K, value: ParkValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const next = () => {
    if (!ready) return;
    setProblem(undefined);
    save.mutate(stepBody('register', values), {
      onSuccess: () => router.push(STEP_HREF.identity),
      onError: () => setProblem('Couldn’t save your hub details. Check your connection and try again.'),
    });
  };

  return (
    <ParkFrame
      title="Register Hub"
      step={1}
      backHref={ACCOUNT_HREF}
      action={
        <>
          {problem !== undefined && <RiskBanner>{problem}</RiskBanner>}
          <Button type="button" disabled={!ready} onClick={next}>
            {save.isPending ? 'Saving…' : 'Continue to verification'}
          </Button>
        </>
      }
    >
      <p className="mb-[16px] text-[12px] leading-[1.6] text-slate">
        Turning a motor park terminal into a verified Komtru custody point — every parcel that passes through
        gets logged, inspected, and only released against a matching PIN.
      </p>
      <form onSubmit={(event) => event.preventDefault()} noValidate>
        <TextField
          label="Motor park"
          placeholder="e.g. God is Good Motors"
          autoComplete="organization"
          value={values.operatorName}
          onChange={(event) => set('operatorName', event.target.value)}
        />
        <TextField
          label="Terminal / branch name"
          placeholder="e.g. Jibowu Park Hub"
          autoComplete="off"
          value={values.branchName}
          onChange={(event) => set('branchName', event.target.value)}
        />
        <TextField
          label="Full address"
          autoComplete="street-address"
          value={values.addressLine}
          onChange={(event) => set('addressLine', event.target.value)}
        />
        <Select
          label="State"
          value={values.stateId}
          onChange={(event) => {
            set('stateId', event.target.value);
            set('cityId', '');
          }}
        >
          <option value="">Choose a state</option>
          {states.map((state) => (
            <option key={state.id} value={state.id}>
              {state.name}
            </option>
          ))}
        </Select>
        <Select
          label="City"
          value={values.cityId}
          disabled={values.stateId === ''}
          onChange={(event) => set('cityId', event.target.value)}
        >
          <option value="">
            {values.stateId === ''
              ? 'Choose a state first'
              : cities.isPending
                ? 'Loading cities…'
                : 'Choose a city'}
          </option>
          {cities.data?.map((city) => (
            <option key={city.id} value={city.id}>
              {city.name}
            </option>
          ))}
        </Select>
        <TextField
          label="Your phone number"
          type="tel"
          autoComplete="tel"
          placeholder="+234 801 234 5678"
          value={values.contactPhone}
          onChange={(event) => set('contactPhone', event.target.value)}
          invalid={phoneWrong}
          {...(phoneWrong ? { helper: 'Enter a phone number, like +234 801 234 5678' } : {})}
        />
      </form>
      <Banner tone="info" title="Reviewed before it goes live">
        A TrustOps specialist reviews every new hub before it can log its first parcel.
      </Banner>
    </ParkFrame>
  );
}
