import { Banner, Button, SectionLabel, StatusHero, TermList, TermRow } from '@komtru/ui-kit';

/**
 * U6, "Damage logged — trade frozen". Drawn from the server's answer (the parcel is in EXCEPTION, or a custody
 * case was opened), never from what the agent tapped, and reached from an inspection or an arrival.
 */
export function HoldNotice({
  code,
  caseId,
  tampered = false,
}: {
  code: string;
  caseId: string | null;
  tampered?: boolean;
}): React.JSX.Element {
  return (
    <>
      <StatusHero tone="warning" title={tampered ? 'Tampering logged' : 'Damage logged'}>
        {code} is on hold — neither released to the buyer nor returned to the seller until TrustOps reviews
        your photo and notes.
      </StatusHero>
      <Banner tone="warning" title="This parcel is now locked at your hub">
        Don&apos;t hand it to anyone — including the buyer — until you see it marked &quot;Cleared for
        pickup&quot; here.
      </Banner>
      <SectionLabel>What happens next</SectionLabel>
      <TermList aria-label="What happens next" className="mb-[16px]">
        <TermRow label="Buyer & seller">Both notified automatically</TermRow>
        <TermRow label="Escrow">Stays protected either way</TermRow>
        <TermRow label="Your role">Nothing further — TrustOps takes it from here</TermRow>
      </TermList>
      {caseId !== null && (
        <p className="mb-[16px] text-[11px] text-slate">
          Case reference <span className="font-mono">{caseId}</span>
        </p>
      )}
      <Button asChild variant="secondary">
        <a href="/" className="block text-center no-underline">
          Back to Hub Dashboard
        </a>
      </Button>
    </>
  );
}
