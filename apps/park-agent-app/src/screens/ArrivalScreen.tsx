'use client';

import { Banner, Button, EmptyState, TextField } from '@komtru/ui-kit';
import { useState } from 'react';
import { ActionStatus } from '../components/ActionStatus';
import { HoldNotice } from '../components/HoldNotice';
import { ScreenFooter } from '../components/ScreenFooter';
import { BarcodeScanner, type DetectorFactory } from '../components/BarcodeScanner';
import { findByReference } from '../hubs/dashboard';
import { parcelsOf, useAgentParcels, useHub } from '../hubs/HubProvider';
import { useAction, useActionSnapshot, useActions } from '../queue/ActionProvider';

const PIN = /^[0-9]{4}$/;

interface ArrivalOutcome {
  parcelId: string | undefined;
  held: boolean;
  caseId: string | null;
  finalHub: boolean;
}

/** The arrival call's answer, narrowed. The queue hands back `unknown`. */
function outcomeOf(result: unknown): ArrivalOutcome {
  const r = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>;
  const caseId = typeof r['caseId'] === 'string' ? r['caseId'] : null;
  return {
    parcelId: typeof r['parcelId'] === 'string' ? r['parcelId'] : undefined,
    held: r['status'] === 'EXCEPTION' || caseId !== null,
    caseId,
    finalHub: r['finalHub'] === true,
  };
}

const PIN_PENDING_NOTE =
  "It carries the seller's PIN, which Komtru has not checked yet. If the PIN is wrong it will use one of the three attempts when it sends, so do not type it again.";

/**
 * U2. The agent scans or types the trade code (or the courier's waybill); a seller dropping a parcel off also
 * gives a 4-digit PIN. Whether it is a drop-off is known from the parcel list when the code is one the hub
 * already expects; for a code it does not recognise the PIN stays optional and the server says if it was
 * needed. The arrival goes through the durable queue: this screen says "Waiting to send" until Komtru has
 * answered, and only then offers the inspection.
 */
export function ArrivalScreen({ detectorFactory }: { detectorFactory?: DetectorFactory }): React.JSX.Element {
  const { can } = useHub();
  const parcels = useAgentParcels();
  const actions = useActions();
  const [reference, setReference] = useState('');
  const [pin, setPin] = useState('');
  const [touched, setTouched] = useState(false);
  const [actionId, setActionId] = useState<string>();
  const action = useAction(actionId);
  const snapshot = useActionSnapshot();

  if (!can.receive) {
    return (
      <EmptyState
        tone="error"
        title="You can't log arrivals at this hub"
        body="Logging a parcel in needs receive rights. Ask your hub's primary agent."
        action={
          <Button asChild variant="secondary">
            <a href="/" className="block text-center no-underline">
              Back to the hub dashboard
            </a>
          </Button>
        }
      />
    );
  }

  const known = findByReference(parcelsOf(parcels.data), reference);
  const dropOff = known?.leg === 'SOURCE';
  const arrival = known?.leg === 'DESTINATION';
  const busy = action?.status === 'queued' || action?.status === 'retrying';
  // An arrival from an earlier visit still waiting on this phone: typing a PIN again could spend a second attempt.
  const waitingElsewhere =
    !busy &&
    Object.values(snapshot.actions).some(
      (a) => a.endpoint === 'logParkArrival' && (a.status === 'queued' || a.status === 'retrying'),
    );
  const confirmed = action?.status === 'confirmed';

  const referenceError =
    touched && reference.trim().length < 3 ? 'Enter the trade code or waybill' : undefined;
  const pinError =
    touched && ((dropOff && !PIN.test(pin)) || (pin !== '' && !PIN.test(pin)))
      ? 'The PIN is 4 digits'
      : undefined;

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setTouched(true);
    if (reference.trim().length < 3 || (dropOff && !PIN.test(pin)) || (pin !== '' && !PIN.test(pin))) return;
    const state = await actions.submit('logParkArrival', {
      body: { reference: reference.trim(), ...(pin === '' || arrival ? {} : { pin }) },
    });
    setActionId(state.id);
  };

  if (confirmed && action !== undefined) {
    const outcome = outcomeOf(action.result);
    const parcelId = outcome.parcelId;
    if (outcome.held) {
      return <HoldNotice code={known?.tradeCode ?? reference.trim()} caseId={outcome.caseId} />;
    }
    return (
      <>
        <ActionStatus action={action} what="The arrival" />
        <p className="mb-[16px] text-[12.5px] text-slate">
          {can.inspect
            ? 'Next, check the seal and take a photo before anyone can collect it.'
            : 'The parcel is logged. An agent with inspection rights checks the seal next.'}{' '}
          {outcome.finalHub
            ? 'The buyer collects it here.'
            : 'It goes on to another hub: this app does not hand it to the onward carrier yet.'}
        </p>
        <div className="flex flex-col gap-[8px]">
          {can.inspect && parcelId !== undefined && (
            <Button asChild>
              <a href={`/parcels/${parcelId}/inspect`} className="block text-center no-underline">
                Start inspection
              </a>
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setActionId(undefined);
              setReference('');
              setPin('');
              setTouched(false);
            }}
          >
            Log another parcel
          </Button>
          <Button asChild variant="secondary">
            <a href="/" className="block text-center no-underline">
              Back to the hub dashboard
            </a>
          </Button>
        </div>
      </>
    );
  }

  return (
    <form id="arrival-form" onSubmit={(event) => void submit(event)} noValidate>
      <TextField
        label="Trade code or waybill"
        mono
        value={reference}
        disabled={busy}
        onChange={(event) => {
          setReference(event.target.value);
        }}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        invalid={referenceError !== undefined}
        helper={referenceError ?? 'Scan the waybill barcode, or type the code printed on it.'}
      />
      <BarcodeScanner
        {...(detectorFactory === undefined ? {} : { detectorFactory })}
        onDetect={(value) => {
          setReference(value);
        }}
      />
      {known !== undefined && (
        <p className="mb-[14px] text-[12px] text-slate">
          {dropOff
            ? 'This is a seller drop-off. Ask the seller for the 4-digit PIN from their trade.'
            : arrival
              ? 'This parcel is arriving from another hub. No PIN is needed to log it in.'
              : 'This parcel is not due for logging in.'}
        </p>
      )}
      {!arrival && (
        <TextField
          label={dropOff ? "Seller's drop-off PIN" : "Seller's drop-off PIN, if they are dropping it off"}
          value={pin}
          disabled={busy}
          inputMode="numeric"
          maxLength={4}
          autoComplete="off"
          onChange={(event) => {
            setPin(event.target.value.replace(/\D/g, ''));
          }}
          invalid={pinError !== undefined}
          helper={pinError ?? 'Four digits. A wrong PIN uses up one of three attempts.'}
        />
      )}
      {waitingElsewhere && (
        <Banner tone="warning" title="An arrival is still waiting to send">
          One from this phone has not reached Komtru yet. Wait for it to send before logging another: a PIN
          typed again could use up a second attempt.
        </Banner>
      )}
      {action?.status === 'rejected' && action.failure?.status === 404 && (
        <Banner tone="risk" title="We don't have this one at this hub">
          Check the trade code or waybill, and that the parcel is meant for this hub. Nothing was recorded.
        </Banner>
      )}
      {action?.status === 'rejected' && action.failure?.status !== 404 && (
        <>
          <ActionStatus action={action} what="The arrival" />
          {action.failure?.attemptsRemaining !== undefined && (
            <Banner tone="warning">
              {action.failure.attemptsRemaining === 1
                ? 'One more attempt before this gets flagged for TrustOps review.'
                : `${String(action.failure.attemptsRemaining)} more attempts before this gets flagged for TrustOps review.`}
            </Banner>
          )}
        </>
      )}
      {busy && action !== undefined && (
        <ActionStatus
          action={action}
          what="The arrival"
          {...(pin !== '' && !arrival ? { note: PIN_PENDING_NOTE } : {})}
        />
      )}
      <ScreenFooter>
        <Button type="submit" form="arrival-form" disabled={busy || waitingElsewhere}>
          {busy ? 'Waiting to send…' : 'Confirm arrival'}
        </Button>
      </ScreenFooter>
    </form>
  );
}
