'use client';

import { Banner, Button, Chip, EmptyState, Skeleton, StatusHero, TextField } from '@komtru/ui-kit';
import { useState } from 'react';
import { ActionStatus } from '../components/ActionStatus';
import { ScreenFooter } from '../components/ScreenFooter';
import { chipFor } from '../hubs/dashboard';
import { useHub } from '../hubs/HubProvider';
import { attemptsWarning } from '../hubs/pin';
import { canReleaseParcel } from '../hubs/permissions';
import { useAction, useActions } from '../queue/ActionProvider';
import { useParcel } from './ParcelScreen';

const PIN = /^[0-9]{4}$/;

/** `.info-banner`'s mark in the reference. */
const INFO_MARK = (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4M12 8h.01" />
  </svg>
);

/**
 * `.guard-lock-banner`'s mark: the refusal and the lock both wear it, as the reference's do.
 *
 * The refusal keeps that banner's amber too, which is the same amber U6's hold uses: the parcel is held, not
 * lost, and the person at the counter may simply have the wrong code. The locked state the reference does not
 * draw is the risk pair, because at that point nothing an agent does can release the parcel.
 */
const ALERT_MARK = (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16h.01" />
  </svg>
);

/**
 * The note under a queued release: the PIN is on the phone and has not been checked.
 *
 * It matters more here than anywhere else in the app. A release that has not reached Komtru has spent no
 * attempt yet, and an agent who retypes the PIN "because nothing happened" spends two of the three.
 */
const PIN_PENDING_NOTE =
  "It carries the buyer's PIN, which Komtru has not checked yet. If the PIN is wrong it will use one of the three attempts when it sends, so do not type it again.";

/** The release call's answer, narrowed: the queue hands back `unknown`. */
const releasedFrom = (result: unknown): boolean =>
  typeof result === 'object' && result !== null && (result as { status?: unknown }).status === 'RELEASED';

function Locked({ parcelId }: { parcelId: string }): React.JSX.Element {
  return (
    <>
      <Banner tone="risk" icon={ALERT_MARK} title="This PIN is locked">
        Three attempts have failed, so release is frozen and Komtru is looking into it. Keep the parcel at the
        hub and hand it to nobody — including anyone who says they are the buyer.
      </Banner>
      <div className="flex flex-col gap-[8px]">
        <Button asChild variant="secondary">
          <a
            href={`/incident?parcel=${parcelId}&reason=PIN_WRONG`}
            className="block text-center no-underline"
          >
            Flag this pickup attempt
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href="/" className="block text-center no-underline">
            Back to Hub Dashboard
          </a>
        </Button>
      </div>
    </>
  );
}

/**
 * U4, and U5 when the PIN does not match.
 *
 * The one action that actually releases a parcel. Everything the screen says about the outcome comes from the
 * server's answer: "Handed over" is drawn from a `RELEASED` status the server sent, the remaining-attempts
 * count is the `attemptsRemaining` the 422 carried, and a locked PIN is the 409's own code — the app never
 * counts attempts, and never decides a PIN was right.
 *
 * No money (C23). The handling fee is cash between the buyer and the agent; the success state reminds the
 * agent to take it and says, plainly, that Komtru records nothing about it. No amount is shown because none
 * is in any contract this app reads.
 */
export function HandoverScreen({ id }: { id: string }): React.JSX.Element {
  const { canAt } = useHub();
  const parcel = useParcel(id);
  const actions = useActions();
  const [pin, setPin] = useState('');
  const [touched, setTouched] = useState(false);
  const [actionId, setActionId] = useState<string>();
  const action = useAction(actionId);

  if (parcel.isPending) {
    return (
      <div role="status" aria-label="Loading parcel">
        <Skeleton lines={4} />
      </div>
    );
  }
  if (parcel.isError) {
    return (
      <EmptyState
        tone="error"
        title="We couldn't load this parcel"
        body="It may not be at one of your hubs, or the connection dropped. Nothing has been released."
        action={
          <Button type="button" onClick={() => void parcel.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  const data = parcel.data;
  const code = data.tradeCode ?? 'this parcel';
  if (!canReleaseParcel(data, canAt(data.hubId)) && action === undefined) {
    return (
      <EmptyState
        tone="error"
        title="You can't hand this parcel over"
        body="A handover needs release rights at this hub, and a parcel that is in your custody and cleared for pickup. Ask your hub's primary agent."
        action={
          <Button asChild variant="secondary">
            <a href={`/parcels/${data.id}`} className="block text-center no-underline">
              Back to the parcel
            </a>
          </Button>
        }
      />
    );
  }

  // The last failure, whatever the queue is still doing with the entry. A locked PIN comes back as a 409, and
  // the queue retries every 409 because that is what the idempotency gate's "retry in a moment" needs — ten
  // times, with backoff. The agent is standing at a counter: once the server has said "locked", the screen says
  // so, and the retries that follow change nothing because nothing can release this parcel now.
  const failure = action?.failure;
  const locked = failure?.code === 'PARK_PIN_LOCKED' || (action === undefined && data.pins.PICKUP.locked);
  if (locked) return <Locked parcelId={data.id} />;

  if (action?.status === 'confirmed' && releasedFrom(action.result)) {
    return (
      <>
        <StatusHero tone="success" title="Handed over">
          {code} is released to the buyer. The PIN matched, and Komtru has recorded the handover against your
          hub.
        </StatusHero>
        <Banner tone="info" icon={INFO_MARK} title="Collect the cash handling fee now">
          Take the handling fee from the buyer in cash before they leave. Komtru records nothing about it: it
          is not in the trade, not in escrow and not on this screen.
        </Banner>
        <Button asChild variant="secondary">
          <a href="/" className="block text-center no-underline">
            Back to Hub Dashboard
          </a>
        </Button>
      </>
    );
  }

  const busy = action?.status === 'queued' || action?.status === 'retrying';
  const wrongPin = failure?.code === 'PARK_PIN_INVALID';
  const pinError = touched && !PIN.test(pin) ? 'The PIN is 4 digits' : undefined;

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setTouched(true);
    if (!PIN.test(pin)) return;
    const state = await actions.submit('releaseParkParcel', { params: { id: data.id }, body: { pin } });
    setActionId(state.id);
  };

  const retry = (): void => {
    setActionId(undefined);
    setPin('');
    setTouched(false);
  };

  return (
    <form id="handover-form" onSubmit={(event) => void submit(event)} noValidate>
      <div className="mb-[16px] flex items-start justify-between gap-[8px]">
        <h2 className="font-mono text-[16px] font-semibold">{code}</h2>
        <Chip tone={chipFor(data).tone}>{chipFor(data).label}</Chip>
      </div>
      {wrongPin && (
        <Banner tone="warning" icon={ALERT_MARK} title="PIN doesn't match — parcel stays held">
          Nothing releases on a wrong PIN. Ask the person to check their Active Trade screen for the correct
          code.
        </Banner>
      )}
      <TextField
        label="Ask the buyer for their pickup PIN"
        value={pin}
        disabled={busy}
        inputMode="numeric"
        maxLength={4}
        autoComplete="off"
        placeholder="····"
        className="text-center font-mono text-[22px] tracking-[.3em]"
        onChange={(event) => {
          setPin(event.target.value.replace(/\D/g, ''));
        }}
        invalid={pinError !== undefined || wrongPin}
        helper={
          pinError ??
          (wrongPin && failure?.attemptsRemaining !== undefined
            ? `${attemptsWarning(failure.attemptsRemaining)} — never release on a hunch, even if the person insists they're the buyer.`
            : 'Four digits, from the buyer’s own trade. A wrong PIN uses up one of three attempts.')
        }
      />
      {!wrongPin && action?.status !== 'rejected' && (
        <Banner tone="info" icon={INFO_MARK}>
          Never release a parcel without this PIN matching — it&apos;s the only proof the person in front of
          you is the actual buyer.
        </Banner>
      )}
      {action !== undefined && !wrongPin && (
        <ActionStatus action={action} what="The handover" {...(busy ? { note: PIN_PENDING_NOTE } : {})} />
      )}
      <ScreenFooter>
        {wrongPin ? (
          <>
            <Button type="button" variant="secondary" onClick={retry}>
              Try again
            </Button>
            <Button asChild variant="secondary">
              <a
                href={`/incident?parcel=${data.id}&reason=PIN_WRONG`}
                className="block text-center no-underline"
              >
                Flag this pickup attempt
              </a>
            </Button>
          </>
        ) : (
          <Button type="submit" form="handover-form" disabled={busy}>
            {busy
              ? 'Waiting to send…'
              : action?.status === 'rejected'
                ? 'Try again'
                : 'Validate & release parcel'}
          </Button>
        )}
      </ScreenFooter>
    </form>
  );
}
