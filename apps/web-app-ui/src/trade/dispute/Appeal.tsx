'use client';

// AC6 and DX-30 — "File an Appeal". Behind the "File an appeal" buttons on H1 and the case status screen.
//
// The banner states the rule the platform actually enforces: one per case, a different reviewer,
// and no reopening of evidence already submitted. The screen is drawn only when the platform says
// an appeal is still available, so it never offers a door that is already shut.
//
// DX-30's desktop shape (F-070): the appeal itself in the main column — the decision being
// appealed, then what you want to say about it — and the case timeline beside it, so the thing
// being appealed stays in view while it is written. Two of the reference's main-column elements
// are deliberately absent, and the omission is the honest answer rather than a gap: a **grounds**
// choice and an **add new evidence** upload would both have to be sent somewhere, and the
// platform's appeal takes a reason and nothing else. Drawing either one would be a control that
// quietly throws the person's answer away. `ReasonChoice` in ./parts is ready for the grounds
// picker on the day the endpoint grows a field for it.
import { useState } from 'react';
import type { DecisionOutcome, DisputeDecision, DisputeDetail } from '@komtru/api-client';
import { useAppealDispute } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  NoteBanner,
  TermList,
  TermRow,
  TextArea,
  type VersionStep,
  VersionTimeline,
} from '@komtru/ui-kit';
import { Frame, Refusal, TradeGate } from '../delivery/parts';
import { partyName, problemMessage } from '../format';
import { DisputeGate, caseSteps } from './parts';
import { CaseRail, RailBlock } from './rail';
import { disputeStatusHref } from './routes';
import { APPEAL_NOTE, canAppeal, returnDecision } from './words';

const TITLE = 'File an Appeal';

export function Appeal({ id, disputeId }: { id: string; disputeId?: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title={TITLE} wide>
      {(trade) => (
        <DisputeGate id={id} disputeId={disputeId} title={TITLE} wide>
          {(dispute) =>
            canAppeal(dispute) ? (
              <Form
                id={id}
                dispute={dispute}
                other={trade.counterparty ? partyName(trade.counterparty) : 'The other party'}
              />
            ) : (
              <Refusal
                wide
                id={id}
                title={TITLE}
                why={
                  dispute.appealFiledAt !== null
                    ? 'This case has already been appealed. One appeal per case — the lead reviewing it has the final say.'
                    : 'There is no decision to appeal yet. An appeal opens once the case has been decided.'
                }
              />
            )
          }
        </DisputeGate>
      )}
    </TradeGate>
  );
}

function Form({
  id,
  dispute,
  other,
}: {
  id: string;
  dispute: DisputeDetail;
  other: string;
}): React.JSX.Element {
  const [reason, setReason] = useState('');
  const appeal = useAppealDispute();
  const ready = reason.trim().length > 0;
  // `canAppeal` is true only on a DECIDED case, so there is a decision; it is still read rather
  // than assumed, and the row is simply absent if the platform sent none.
  const decided = dispute.decisions.at(-1);

  /* DX-30's rail: the case so far. It is the one thing a person writing an appeal keeps looking
     back at, and it is a record rather than something to do — which is why the reference moves
     it out of the column the appeal is written in. */
  const rail = (
    <CaseRail>
      <RailBlock title="Case timeline">
        <VersionTimeline aria-label="Case timeline" steps={appealSteps(dispute, other)} />
      </RailBlock>
    </CaseRail>
  );

  return (
    <Frame title={TITLE} id={id} wide aside={rail} asideLabel="The case this appeal is about">
      <NoteBanner>{APPEAL_NOTE}</NoteBanner>

      {decided !== undefined && (
        <TermList aria-label="The decision you are appealing">
          <TermRow label="Decision">{decisionWords(dispute, decided)}</TermRow>
        </TermList>
      )}

      <TextArea
        label="What specifically do you disagree with?"
        rows={5}
        placeholder="Explain what you think was missed or misjudged"
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
        }}
        maxLength={2000}
        helper="Only what wasn’t already part of the original case."
      />

      {appeal.isError && (
        <p role="alert" className="mt-[4px] text-[12px] text-risk-on-soft">
          {problemMessage(appeal.error, 'We couldn’t file the appeal. Try again.')}
        </p>
      )}

      <ActionStack className="md:flex-row md:justify-end">
        <Button
          className="md:w-auto! md:px-[22px]"
          disabled={!ready || appeal.isPending}
          onClick={() => {
            if (!ready || appeal.isPending) return;
            appeal.mutate(
              { disputeId: dispute.id, reason: reason.trim() },
              {
                onSuccess: () => {
                  window.location.assign(disputeStatusHref(id));
                },
              },
            );
          }}
        >
          {appeal.isPending ? 'Submitting…' : 'Submit appeal'}
        </Button>
        <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
          <a href={disputeStatusHref(id)}>Back to the case</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/**
 * The rail's steps: the case's own timeline, with the appeal window as the live step when the
 * platform says that clock is running.
 *
 * The reference draws the window as "Open · 72h". 72h is an example in a drawing, not a rule this
 * screen knows — so the row is built from `window.remaining`, the platform's own answer, and is
 * absent entirely when there is no appeal clock to report.
 */
function appealSteps(dispute: DisputeDetail, other: string): VersionStep[] {
  const steps = caseSteps(dispute, other);
  const { kind, remaining } = dispute.window;
  if (kind !== 'APPEAL' || remaining === null) return steps;
  const left = remaining.expired
    ? 'Closing'
    : remaining.hours > 0
      ? `Open · ${String(remaining.hours)}h left`
      : `Open · ${String(remaining.minutes)}m left`;
  return [...steps, { id: 'appeal-window', title: 'Appeal window', detail: left, state: 'active' }];
}

/**
 * DX-30's "Decision" row — what is being appealed, named from the decision the platform recorded.
 *
 * The outcome name only; no amount. The decision's figures belong to the outcome screen, which has
 * already shown them, and repeating a money line here would be a second place for it to go stale.
 */
function decisionWords(dispute: DisputeDetail, decision: DisputeDecision): string {
  if (returnDecision(dispute) !== undefined) return 'Return + full refund';
  return OUTCOME_WORDS[decision.outcome];
}

const OUTCOME_WORDS: Record<DecisionOutcome, string> = {
  REFUND_BUYER_FULL: 'Full refund',
  REFUND_BUYER_PARTIAL: 'Partial refund',
  RELEASE_SELLER_FULL: 'Payment released to the seller',
  RELEASE_SELLER_PARTIAL: 'Payment partly released, partly refunded',
};
