'use client';

import { Banner, Button, EmptyState, OptionCard, SectionLabel } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActionStatus } from '../components/ActionStatus';
import { ScreenFooter } from '../components/ScreenFooter';
import { StatCell } from '../components/StatCell';
import { EXPLANATIONS, explain, saveLast, summarise, type Explanation } from '../hubs/count';
import { useCountState } from '../hubs/useCount';
import { useHub } from '../hubs/HubProvider';
import { useActions, useAction } from '../queue/ActionProvider';

const todayOnThisPhone = (): string =>
  new Date().toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });

/**
 * SP-M45. Differences are named, explained and sent as they are. What "send" can honestly do today: a parcel
 * the agent could not find is reported as a custody incident through the durable queue (the same call PA10
 * makes, so TrustOps sees it and the parcel is held); everything else is kept on this phone, because Komtru has
 * no place to store a count yet. The screen says which is which, and never says "sent" for something that was not.
 */
export function CountSummaryScreen(): React.JSX.Element {
  const { assignment, can } = useHub();
  const { state, ready, update } = useCountState(assignment.hub.id);
  const actions = useActions();
  const router = useRouter();
  const [actionIds, setActionIds] = useState<Record<string, string>>({});

  if (!ready) return <div role="status" aria-label="Loading the count" />;
  if (state === null) {
    return (
      <EmptyState
        title="No count to summarise"
        body="Start a count and scan what the hub holds first."
        action={
          <Button asChild>
            <a href="/count" className="block text-center no-underline">
              Start a count
            </a>
          </Button>
        }
      />
    );
  }

  const summary = summarise(state);
  const cantFind = summary.missing.filter(
    (parcel) => !parcel.frozen && state.explanations[parcel.id] === 'CANT_FIND',
  );
  // Only an agent with a custody right may raise an incident; for the rest it stays on the phone, as the banner says.
  const lost = can.raiseIncident ? cantFind : [];
  const unexplained = summary.missing.filter((parcel) => state.explanations[parcel.id] === undefined);

  const send = async (): Promise<void> => {
    const ids: Record<string, string> = {};
    for (const parcel of lost) {
      const queued = await actions.submit('raiseParkException', {
        params: { id: parcel.id },
        body: { note: 'Parcel missing from expected arrival: not found in the hub count' },
      });
      ids[parcel.id] = queued.id;
    }
    setActionIds(ids);
    const differences = summary.missing.length + summary.extra;
    saveLast(assignment.hub.id, { on: todayOnThisPhone(), allMatched: summary.allMatched, differences });
    update({ ...state, sent: true });
  };

  if (state.sent) {
    return (
      <>
        <h2 className="mb-[3px] font-display text-[19px] font-semibold tracking-[-.01em]">Count recorded</h2>
        <p className="mb-[16px] text-[12.5px] leading-[1.55] text-slate">
          {summary.allMatched
            ? 'Everything matched. This count is kept on this phone.'
            : 'The differences are listed below, kept on this phone.'}
        </p>
        {Object.entries(actionIds).map(([parcelId, id]) => (
          <SentIncident
            key={parcelId}
            id={id}
            code={state.expected.find((parcel) => parcel.id === parcelId)?.tradeCode ?? 'The parcel'}
          />
        ))}
        {summary.extra > 0 && (
          <Banner tone="info" title="Parcels not on our list">
            {summary.extra} {summary.extra === 1 ? 'code was' : 'codes were'} scanned that this hub does not
            expect. Use &quot;Report an incident&quot; from the dashboard if one of them needs TrustOps.
          </Banner>
        )}
        <Button asChild variant="secondary">
          <a href="/" className="block text-center no-underline">
            Back to Hub Dashboard
          </a>
        </Button>
      </>
    );
  }

  return (
    <>
      <h2 className="mb-[3px] font-display text-[19px] font-semibold tracking-[-.01em]">Almost done</h2>
      <p className="mb-[16px] text-[12.5px] leading-[1.55] text-slate">
        Tell us about anything that didn’t match.
      </p>
      <div className="mb-[16px] grid grid-cols-2 gap-[8px]">
        <StatCell label="Matched" value={summary.matched} />
        <StatCell label="Missing" value={summary.missing.length} />
        <StatCell label="Extra" value={summary.extra} />
        <StatCell label="Frozen" value={summary.frozen} />
      </div>
      {summary.missing.map((parcel) => (
        <fieldset key={parcel.id} className="m-0 mb-[10px] border-0 p-0">
          <legend className="mb-[8px] text-[11px] font-bold tracking-[.04em] text-slate uppercase">
            {parcel.tradeCode ?? parcel.waybill ?? 'A parcel'} is missing
          </legend>
          {(Object.keys(EXPLANATIONS) as Explanation[]).map((key) => (
            <OptionCard
              key={key}
              name={`missing-${parcel.id}`}
              value={key}
              checked={state.explanations[parcel.id] === key}
              onChange={() => {
                update(explain(state, parcel.id, key));
              }}
            >
              {EXPLANATIONS[key]}
            </OptionCard>
          ))}
        </fieldset>
      ))}
      {summary.allMatched && (
        <Banner tone="success" title="Everything matches">
          Every parcel the hub is expected to hold was found, and nothing extra turned up.
        </Banner>
      )}
      <SectionLabel>What happens next</SectionLabel>
      <Banner tone="info">
        A parcel you say you can’t find is reported to TrustOps as an incident now, and held. Every other
        difference is kept on this phone. Being honest here protects you.
      </Banner>
      {!can.raiseIncident && cantFind.length > 0 && (
        <Banner tone="warning" title="You can’t report incidents here">
          Your role at this hub cannot raise an incident, so a missing parcel stays on this phone. Tell your
          hub’s primary agent.
        </Banner>
      )}
      <ScreenFooter>
        <div className="flex flex-col gap-[8px]">
          <Button
            type="button"
            disabled={unexplained.length > 0}
            onClick={() => {
              void send();
            }}
          >
            Send the count
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              router.push('/count/scan');
            }}
          >
            Go back
          </Button>
        </div>
      </ScreenFooter>
    </>
  );
}

/** One incident the count queued: its own honest receipt. */
function SentIncident({ id, code }: { id: string; code: string }): React.JSX.Element | null {
  const action = useAction(id);
  return action === undefined ? null : <ActionStatus action={action} what={`The incident for ${code}`} />;
}
