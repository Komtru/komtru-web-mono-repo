'use client';

import {
  Banner,
  Button,
  EmptyState,
  OptionCard,
  SectionLabel,
  StatusHero,
  TextArea,
  TextField,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { ActionStatus } from '../components/ActionStatus';
import { ScreenFooter } from '../components/ScreenFooter';
import { PhotoCapture } from '../components/PhotoCapture';
import { findByReference } from '../hubs/dashboard';
import { parcelsOf, useAgentParcels, useHub } from '../hubs/HubProvider';
import { INCIDENT_REASONS, composeNote, detailMax, type IncidentReason } from '../hubs/incident';
import { useAction, useActions } from '../queue/ActionProvider';

const caseIdOf = (value: unknown): string | null =>
  typeof value === 'object' && value !== null && 'caseId' in value && typeof value.caseId === 'string'
    ? value.caseId
    : null;

/**
 * PA10. Reached from the dashboard, from a parcel, and (with `reason`) from a refused handover. Any custody flag
 * may raise one: it is a safety valve, so a receive-only agent who finds a crushed box can say so. The parcel is
 * named by trade code and resolved among the parcels this agent may see: never by a hub the client chose.
 */
export function IncidentScreen({
  parcelId,
  reason: initialReason,
}: {
  parcelId?: string | undefined;
  reason?: IncidentReason | undefined;
}): React.JSX.Element {
  const { can } = useHub();
  const parcels = useAgentParcels();
  const actions = useActions();
  const all = parcelsOf(parcels.data);
  const fromLink = parcelId === undefined ? undefined : all.find((p) => p.id === parcelId);

  const [reason, setReason] = useState<IncidentReason>(initialReason ?? 'OTHER');
  const [code, setCode] = useState<string | undefined>();
  const [detail, setDetail] = useState('');
  const [photo, setPhoto] = useState<string>();
  const [touched, setTouched] = useState(false);
  const [actionId, setActionId] = useState<string>();
  const action = useAction(actionId);

  if (!can.raiseIncident) {
    return (
      <EmptyState
        tone="error"
        title="You can't report an incident at this hub"
        body="Reporting needs a custody role at the hub. Ask your hub's primary agent."
      />
    );
  }

  const typed = code ?? fromLink?.tradeCode ?? '';
  const parcel = fromLink !== undefined && code === undefined ? fromLink : findByReference(all, typed);
  const codeError =
    touched && parcel === undefined
      ? typed.trim() === ''
        ? 'Enter the trade code'
        : "That trade code isn't at your hub"
      : undefined;
  const busy = action?.status === 'queued' || action?.status === 'retrying';

  if (action?.status === 'confirmed') {
    const caseId = caseIdOf(action.result);
    return (
      <>
        <StatusHero tone="warning" title="Incident created">
          {parcel?.tradeCode ?? 'The parcel'} is on hold. TrustOps has the handoff and takes it from here.
        </StatusHero>
        <Banner tone="warning" title="Don't release this parcel">
          Keep it at your hub until you see it marked &quot;Cleared for pickup&quot; here.
        </Banner>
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

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setTouched(true);
    if (parcel === undefined) return;
    const state = await actions.submit('raiseParkException', {
      params: { id: parcel.id },
      body: { note: composeNote(reason, detail), ...(photo === undefined ? {} : { photoFileId: photo }) },
    });
    setActionId(state.id);
  };

  return (
    <form id="incident-form" onSubmit={(event) => void submit(event)} noValidate>
      <fieldset disabled={busy} className="m-0 border-0 p-0">
        <legend className="mb-[8px] text-[11px] font-bold tracking-[.04em] text-slate uppercase">
          What happened?
        </legend>
        {INCIDENT_REASONS.map((option) => (
          <OptionCard
            key={option.value}
            name="reason"
            value={option.value}
            checked={reason === option.value}
            onChange={() => {
              setReason(option.value);
            }}
          >
            {option.label}
          </OptionCard>
        ))}
        <div className="mt-[16px]" />
        <TextField
          label="Trade code"
          mono
          value={typed}
          autoComplete="off"
          onChange={(event) => {
            setCode(event.target.value);
          }}
          invalid={codeError !== undefined}
          helper={codeError}
        />
        <SectionLabel>Evidence</SectionLabel>
        {parcel === undefined ? (
          <p className="mb-[14px] text-[11.5px] text-slate">Enter the trade code to add a photo.</p>
        ) : (
          <PhotoCapture parcelId={parcel.id} label="Photo for the incident" onChange={setPhoto} />
        )}
        <TextArea
          label="Note (optional)"
          rows={3}
          maxLength={detailMax(reason)}
          value={detail}
          onChange={(event) => {
            setDetail(event.target.value);
          }}
        />
      </fieldset>
      <div className="mb-[14px] rounded-md border border-dashed border-trust-indigo bg-trust-indigo-soft px-[14px] py-[13px]">
        <b className="mb-[4px] block text-[11px] text-info-on-soft">TrustOps handoff</b>
        <span className="text-[10.5px] leading-[1.5]">
          Submitting freezes the affected custody action when required and creates a traceable incident ID.
        </span>
      </div>
      {action !== undefined && <ActionStatus action={action} what="The incident" />}
      <ScreenFooter>
        <Button type="submit" form="incident-form" disabled={busy}>
          {busy ? 'Waiting to send…' : 'Create TrustOps incident'}
        </Button>
      </ScreenFooter>
    </form>
  );
}
