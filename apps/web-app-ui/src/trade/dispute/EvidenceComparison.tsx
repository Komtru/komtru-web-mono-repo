'use client';

// Y1 — "Evidence Comparison", and Seller-8's "Submit Evidence" response, which is the same screen
// reached from the seller's side.
//
// The two panels are always both drawn, even when one is empty, and an empty one says "Nothing
// added yet" in so many words. That is not politeness: a comparison that silently omitted the
// empty side would read as "they submitted nothing", which is an accusation the screen has no
// business making — the truth may be that this trade never had dispatch photos at all.
//
// DX-25 at a tablet and a desktop (F-070): "both sides' evidence in two columns with the deadline
// and the money state in the rail". The two panels are already side by side at every width — that
// comparison is the screen — so width gives them room rather than a new shape, and the rail takes
// the money state out of the column beside them. The deadline strip stays at the top of the column
// where the phone puts it: `Frame` draws the rail *after* the content on a phone, so a deadline
// moved into it would arrive at the end of the page on the width that needs it soonest, and a
// second copy for the other width would announce the same clock twice.
//
// The desired-outcome picker is the mediation offer. The reference lists "Full refund with
// return", "Partial settlement" and "Replacement item"; only one of those is a money outcome the
// platform has. Return rides as the agreed note on the money outcome it implies, and "Replacement item" is not
// offered at all: its only fit, RELEASE_SELLER_FULL, would pay the seller on a promise nothing enforces (F-034)
// (Q10: return shipping is self-arranged), which is exactly what the platform stores.
import { useState } from 'react';
import type { ComparisonPanel, DisputeDetail, EvidenceComparison as Comparison } from '@komtru/api-client';
import { useEvidenceComparison, useProposeSettlement } from '@komtru/api-client/react';
import { ActionStack, Button, EmptyState, NoteBanner, SectionLabel, TextArea } from '@komtru/ui-kit';
import { Frame, LoadingFrame, ReadFailed, TradeGate } from '../delivery/parts';
import { problemMessage } from '../format';
import { DisputeCountdown, DisputeGate, ReasonChoice } from './parts';
import { CaseRail, FinancialState } from './rail';
import { RETURN_AGREED_NOTE } from './words';
import { disputeStatusHref, tradeHref } from './routes';

const TITLE = 'Evidence';

/**
 * The three the reference offers, each with the money outcome it really is. `note` is what the
 * platform records beside the amounts so the agreed arrangement survives as words.
 */
const DESIRED = [
  {
    id: 'REFUND_WITH_RETURN',
    label: 'Full refund with return',
    outcome: 'REFUND_BUYER_FULL' as const,
    note: RETURN_AGREED_NOTE,
  },
  {
    id: 'PARTIAL',
    label: 'Partial settlement',
    outcome: 'REFUND_BUYER_PARTIAL' as const,
    note: null,
  },
];

/**
 * Whether the rail is drawn: see `Loaded`. The predicate lives beside both the branch that draws the
 * rail and the skeleton that stands in for it, because a skeleton that promised a column the arriving
 * screen does not have — or withheld one it does — is the jump this screen is here to avoid.
 */
const caseUndecided = (dispute: DisputeDetail): boolean =>
  dispute.decisions.length === 0 && dispute.status !== 'CLOSED';

export function EvidenceComparison({ id, disputeId }: { id: string; disputeId?: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title={TITLE} wide>
      {() => (
        <DisputeGate id={id} disputeId={disputeId} title={TITLE} wide>
          {(dispute) => <Body id={id} dispute={dispute} />}
        </DisputeGate>
      )}
    </TradeGate>
  );
}

function Body({ id, dispute }: { id: string; dispute: DisputeDetail }): React.JSX.Element {
  const comparison = useEvidenceComparison(dispute.id);

  if (comparison.isPending) {
    // The case is already read by the time this runs, so the skeleton knows whether the rail is coming.
    return (
      <LoadingFrame
        title={`${TITLE} · ${dispute.code}`}
        id={id}
        label="Loading the evidence"
        rail={caseUndecided(dispute)}
      />
    );
  }
  if (comparison.isError) {
    return (
      <Frame title={`${TITLE} · ${dispute.code}`} id={id}>
        <ReadFailed error={comparison.error} noun="the evidence" onRetry={() => void comparison.refetch()} />
      </Frame>
    );
  }

  return <Loaded id={id} dispute={dispute} comparison={comparison.data} />;
}

function Loaded({
  id,
  dispute,
  comparison,
}: {
  id: string;
  dispute: DisputeDetail;
  comparison: Comparison;
}): React.JSX.Element {
  const [desired, setDesired] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const propose = useProposeSettlement();
  const open = dispute.status === 'MEDIATION';

  const submit = (): void => {
    const choice = DESIRED.find((option) => option.id === desired);
    if (choice === undefined || propose.isPending) return;
    if (choice.outcome === 'REFUND_BUYER_PARTIAL') return; // guarded by `ready` below
    const whole = dispute.totalEscrowMinor;
    propose.mutate(
      {
        disputeId: dispute.id,
        outcome: choice.outcome,
        amountToBuyerMinor: choice.outcome === 'REFUND_BUYER_FULL' ? whole : '0',
        amountToSellerMinor: choice.outcome === 'REFUND_BUYER_FULL' ? '0' : whole,
        ...(choice.note !== null || note.trim()
          ? { note: [choice.note, note.trim()].filter(Boolean).join(' ') }
          : {}),
      },
      {
        onSuccess: () => {
          window.location.assign(disputeStatusHref(id));
        },
      },
    );
  };

  // A partial settlement needs an amount, and no screen in this feature collects one: splitting
  // the escrow is F-034's job (Track C — mutual settlement). Offering the option and then
  // refusing it would be worse than saying so.
  const partial = desired === 'PARTIAL';
  const ready = desired !== null && !partial;

  /* DX-25's rail: where the money stands while the case runs. Drawn only while the case is still
     undecided — "Protected / Not issued / Held" is a claim about money that a decided or a
     withdrawn case has already overtaken, and this screen has not read what replaced it. */
  const rail = caseUndecided(dispute) ? (
    <CaseRail>
      <FinancialState funds="Protected" refund="Not issued" payout="Held" />
    </CaseRail>
  ) : undefined;

  return (
    <Frame
      title={`${TITLE} · ${dispute.code}`}
      id={id}
      wide
      {...(rail === undefined ? {} : { aside: rail, asideLabel: 'Where the money stands' })}
    >
      <DisputeCountdown dispute={dispute} />

      <SectionLabel>Compare what was promised vs. what arrived</SectionLabel>
      <div className="mb-[16px] grid grid-cols-2 gap-[10px] md:gap-[16px]">
        <Panel title="Seller’s pre-shipment proof" panel={comparison.seller} />
        <Panel title="Buyer’s unboxing photos" panel={comparison.buyer} />
      </div>

      {comparison.custody.length > 0 && (
        <>
          <SectionLabel>Custody photos</SectionLabel>
          <p className="mb-[14px] text-[12px] text-slate">
            {comparison.custody.length} taken while the parcel was with a Park hub.
          </p>
        </>
      )}

      {open ? (
        <>
          <ReasonChoice
            legend="Desired outcome"
            name="desired-outcome"
            options={DESIRED.map((option) => ({ id: option.id, label: option.label }))}
            value={desired}
            onChange={setDesired}
          />

          {partial && (
            <NoteBanner>
              Settling on a part of the payment is agreed between you on the settlement screen, which isn’t in
              the app yet. Choose one of the other two here, or keep talking in the case.
            </NoteBanner>
          )}

          <TextArea
            label="Anything to add?"
            rows={3}
            placeholder="What you’d like to happen, in your own words"
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
            maxLength={1000}
          />

          {propose.isError && (
            <p role="alert" className="mt-[4px] text-[12px] text-risk-on-soft">
              {problemMessage(propose.error, 'We couldn’t send that offer. Try again.')}
            </p>
          )}
        </>
      ) : (
        <NoteBanner>
          Mediation has closed on this case. The evidence above is what a reviewer is looking at.
        </NoteBanner>
      )}

      <ActionStack className="md:flex-row md:justify-end">
        {open && (
          <Button disabled={!ready || propose.isPending} onClick={submit} className="md:w-auto! md:px-[22px]">
            {propose.isPending ? 'Sending…' : 'Submit for mediation'}
          </Button>
        )}
        <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
          <a href={disputeStatusHref(id)}>Back to the case</a>
        </Button>
        <Button asChild variant="ghost" className="md:w-auto! md:px-[22px]">
          <a href={tradeHref(id)}>Return to trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** One side of the comparison. Always drawn; an empty one says so. */
function Panel({ title, panel }: { title: string; panel: ComparisonPanel }): React.JSX.Element {
  const count = panel.fromTrade.length + panel.fromDispute.length;
  return (
    <section className="rounded-md border border-solid border-border-hairline p-[10px] md:bg-surface-primary md:p-[16px]">
      <h3 className="mb-[8px] text-[11px] font-bold uppercase tracking-[.04em] text-slate">{title}</h3>
      {count === 0 ? (
        <EmptyState tone="empty" title="Nothing added yet" body="No photos on this side of the case." />
      ) : (
        <p className="text-[12px] text-slate">
          {count} {count === 1 ? 'item' : 'items'} on the record
        </p>
      )}
    </section>
  );
}
