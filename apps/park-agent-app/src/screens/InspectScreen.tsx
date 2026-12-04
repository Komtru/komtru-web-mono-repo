'use client';

import { SEAL_STATES, type SealState } from '@komtru/api-client';
import {
  Banner,
  Button,
  EmptyState,
  OptionCard,
  SectionLabel,
  Skeleton,
  StatusHero,
  TermList,
  TermRow,
  TextArea,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { ActionStatus } from '../components/ActionStatus';
import { ScreenFooter } from '../components/ScreenFooter';
import { PhotoCapture } from '../components/PhotoCapture';
import { useHub } from '../hubs/HubProvider';
import { canInspectParcel } from '../hubs/permissions';
import { useAction, useActions } from '../queue/ActionProvider';
import { useParcel } from './ParcelScreen';

const SEAL_COPY: Record<SealState, string> = {
  INTACT: 'Intact — no visible tampering',
  DAMAGED: 'Damaged — dented or torn packaging',
  TAMPERED: 'Tampered — resealed or opened',
};

interface InspectResult {
  status: string;
  caseId: string | null;
}
const resultOf = (value: unknown): InspectResult | undefined => {
  if (typeof value !== 'object' || value === null) return undefined;
  const { status, caseId } = value as { status?: unknown; caseId?: unknown };
  return typeof status === 'string'
    ? { status, caseId: typeof caseId === 'string' ? caseId : null }
    : undefined;
};

/**
 * U3, and U6 when the seal is not intact. The server decides the outcome, so U6 is drawn from the server's
 * answer (the parcel is on hold) and never from the agent's own choice of seal. Until the server answers, the
 * screen says "Waiting to send" and nothing else.
 */
export function InspectScreen({ id }: { id: string }): React.JSX.Element {
  const { canAt } = useHub();
  const parcel = useParcel(id);
  const actions = useActions();
  const [seal, setSeal] = useState<SealState>('INTACT');
  const [photo, setPhoto] = useState<string>();
  const [note, setNote] = useState('');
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
        body="It may not be at one of your hubs, or the connection dropped."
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
  if (!canInspectParcel(data, canAt(data.hubId)) && action === undefined) {
    return (
      <EmptyState
        tone="error"
        title="You can't inspect this parcel"
        body="Inspecting needs inspection rights at this hub, and a parcel that is in your custody. Ask your hub's primary agent."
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

  const busy = action?.status === 'queued' || action?.status === 'retrying';
  const result = action?.status === 'confirmed' ? resultOf(action.result) : undefined;

  if (result !== undefined) {
    const held = result.status === 'EXCEPTION' || result.caseId !== null;
    if (held) {
      return (
        <>
          <StatusHero tone="warning" title={seal === 'TAMPERED' ? 'Tampering logged' : 'Damage logged'}>
            {code} is on hold — neither released to the buyer nor returned to the seller until TrustOps
            reviews your photo and notes.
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
          {result.caseId !== null && (
            <p className="mb-[16px] text-[11px] text-slate">
              Incident ID <span className="font-mono">{result.caseId}</span>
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
    return (
      <>
        <StatusHero tone="success" title="Inspection saved">
          {code} is logged as intact, with your photo. It is ready for pickup.
        </StatusHero>
        <Button asChild variant="secondary">
          <a href="/" className="block text-center no-underline">
            Back to Hub Dashboard
          </a>
        </Button>
      </>
    );
  }

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (photo === undefined) return;
    const state = await actions.submit('inspectParkParcel', {
      params: { id: data.id },
      body: { sealState: seal, photoFileId: photo, ...(note.trim() === '' ? {} : { note: note.trim() }) },
    });
    setActionId(state.id);
  };

  return (
    <form id="inspect-form" onSubmit={(event) => void submit(event)} noValidate>
      <fieldset disabled={busy} className="m-0 border-0 p-0">
        <legend className="mb-[8px] text-[11px] font-bold tracking-[.04em] text-slate uppercase">
          Package seal condition
        </legend>
        {SEAL_STATES.map((state) => (
          <OptionCard
            key={state}
            name="seal"
            value={state}
            checked={seal === state}
            onChange={() => {
              setSeal(state);
            }}
          >
            {SEAL_COPY[state]}
          </OptionCard>
        ))}
        {seal !== 'INTACT' && (
          <Banner tone="warning">
            Damaged or tampered parcels are put on hold for TrustOps. Don&apos;t release this one.
          </Banner>
        )}
        <SectionLabel>Photo of parcel on arrival</SectionLabel>
        <PhotoCapture parcelId={data.id} label="Photo of the parcel on arrival" onChange={setPhoto} />
        <p className="mb-[14px] text-[11px] leading-[1.6] text-trust-gray">
          This photo becomes part of the Trust Trail — if a dispute is later raised over transit damage, this
          is the timestamped baseline.
        </p>
        <TextArea
          label="Note (optional)"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </fieldset>
      {action !== undefined && action.status !== 'confirmed' && (
        <ActionStatus action={action} what="The inspection" />
      )}
      <ScreenFooter>
        <Button type="submit" form="inspect-form" disabled={busy || photo === undefined}>
          {busy ? 'Waiting to send…' : action?.status === 'rejected' ? 'Try again' : 'Save inspection'}
        </Button>
        {photo === undefined && !busy && (
          <p className="text-center text-[11px] text-slate">Take the photo to save the inspection.</p>
        )}
      </ScreenFooter>
    </form>
  );
}
