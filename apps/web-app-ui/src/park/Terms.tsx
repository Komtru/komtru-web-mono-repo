'use client';

import { useMyParkApplication } from '@komtru/api-client/react';
import { Banner, Button, SectionLabel, TermList, TermRow } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LoadProblem, Loading } from '../account/states';
import { ParkFrame } from './Frame';
import { ParkLocked, isFirstDraft } from './Locked';
import { STEP_HREF } from './rules';

/**
 * PH4 (T-130): "Handling Fee & Payout" in the reference; here an acknowledgement only. A hub is never paid through
 * Komtru, there is no payout account and no fee figure on this screen: the agent collects the cash handling fee from
 * the buyer directly (design C23), and the fee itself is F-063's. The person confirms they understand that, and
 * nothing is saved.
 */
export function ParkTerms(): React.JSX.Element {
  const router = useRouter();
  const application = useMyParkApplication();
  const [agreed, setAgreed] = useState(false);

  if (application.isPending) {
    return (
      <ParkFrame title="Hub Terms" step={4} backHref={STEP_HREF.authorization} action={null}>
        <Loading label="Loading your application" lines={3} />
      </ParkFrame>
    );
  }
  if (application.data === undefined) {
    return (
      <ParkFrame title="Hub Terms" step={4} backHref={STEP_HREF.authorization} action={null}>
        <LoadProblem what="your application" onRetry={() => void application.refetch()} />
      </ParkFrame>
    );
  }

  if (!isFirstDraft(application.data)) return <ParkLocked application={application.data} />;

  return (
    <ParkFrame
      title="Hub Terms"
      step={4}
      backHref={STEP_HREF.authorization}
      action={
        <Button type="button" disabled={!agreed} onClick={() => router.push(STEP_HREF.review)}>
          Continue to review
        </Button>
      }
    >
      <SectionLabel>How a hub earns</SectionLabel>
      <TermList>
        <TermRow label="Handling fee" checked>
          Collected in cash from the buyer at handover
        </TermRow>
        <TermRow label="Paid through Komtru" checked={false}>
          Never. Komtru does not pay hubs
        </TermRow>
        <TermRow label="Payout account" checked={false}>
          Not needed
        </TermRow>
      </TermList>
      <Banner tone="info">
        The handling fee is the same fixed rate for every Komtru-verified hub. It is not negotiated per hub,
        and the amount is shown to you once your hub is live.
      </Banner>
      <label className="mb-[16px] flex items-start gap-[10px] text-[12px] leading-[1.5]">
        <input
          type="checkbox"
          className="mt-[2px] h-[18px] w-[18px]"
          checked={agreed}
          onChange={(event) => setAgreed(event.target.checked)}
        />
        <span>I understand the handling fee is collected from the buyer, not paid to me by Komtru.</span>
      </label>
    </ParkFrame>
  );
}
