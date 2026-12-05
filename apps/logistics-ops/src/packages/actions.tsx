'use client';

// The controls that move a package, shared by the list and the detail so the two can never offer a
// person different things for the same stage.
//
// Both refuse to send an incomplete write — a refusal needs its reason, a shipment needs its
// tracking number — and both still render what the platform says if it disagrees, because the
// platform is the one that decides. Neither is drawn at all while the company is disabled: a
// button that exists only to come back with a 403 is a worse answer than no button.
import type { LogisticsPackage } from '@komtru/api-client';
import { Button, TextArea, TextField } from '@komtru/ui-kit';
import { useState } from 'react';
import { usePackageActions, type PackageIntent } from './hooks';
import {
  ACTION_LABEL,
  actionsFor,
  fieldMessage,
  packageProblemNotice,
  rejectionReasonError,
  trackingNumberError,
  type Notice,
} from './pipeline';

export interface DecisionProps {
  item: LogisticsPackage;
  /** Where a refusal is said. One banner per screen, never one per row. */
  onNotice: (notice: Notice | null) => void;
  className?: string;
}

/**
 * `REQUESTED`: take it, or refuse it and say why. T-162 puts both in front of the person wherever a
 * requested package appears, which is why this is a component and not two call sites.
 */
export function RequestDecision({ item, onNotice, className }: DecisionProps): React.JSX.Element {
  const run = usePackageActions(item.id);
  const [arming, setArming] = useState(false);
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  const go = (intent: PackageIntent): void => {
    onNotice(null);
    run.mutate(intent, { onError: (error) => onNotice(packageProblemNotice(error)) });
  };

  const refuse = (event: React.FormEvent): void => {
    event.preventDefault();
    const wrong = rejectionReasonError(reason);
    setInvalid(wrong);
    if (wrong !== null) return;
    go({ action: 'reject', reason: reason.trim() });
  };

  // The server's own words win over ours: it may refuse a reason this screen thought was fine.
  const serverSaid = fieldMessage(run.error, 'reason');
  const helper = invalid ?? serverSaid;

  if (!arming) {
    return (
      <div className={className}>
        <div className="flex shrink-0 flex-wrap items-center gap-[12px]">
          <Button
            type="button"
            className="w-auto!"
            disabled={run.isPending}
            onClick={() => {
              go({ action: 'accept' });
            }}
          >
            {run.isPending ? 'Working…' : 'Accept'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={run.isPending}
            onClick={() => {
              setArming(true);
            }}
          >
            Reject
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={refuse} noValidate className={className}>
      <TextArea
        label="Why are you refusing it?"
        name="reason"
        rows={2}
        value={reason}
        invalid={helper !== undefined && helper !== null}
        {...(helper === undefined || helper === null
          ? { helper: 'The seller reads this, then picks another way to ship.' }
          : { helper })}
        onChange={(event) => {
          setReason(event.target.value);
        }}
      />
      <div className="mt-[10px] flex flex-wrap items-center gap-[12px]">
        <Button type="submit" variant="danger" className="w-auto!" disabled={run.isPending}>
          {run.isPending ? 'Sending…' : 'Send refusal'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={run.isPending}
          onClick={() => {
            setArming(false);
            setInvalid(null);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * The rest of the line: one step at a time, named rather than inferred, so a screen a stage out of
 * date is told so with a 409 instead of silently moving a package the person was not looking at.
 *
 * `SHIPPED` carries the tracking number, and the field is required here as well as at the platform:
 * a person should be told before the request goes, and told again in the platform's words if it
 * refuses anyway.
 */
export function AdvanceAction({ item, onNotice, className }: DecisionProps): React.JSX.Element | null {
  const run = usePackageActions(item.id);
  const [tracking, setTracking] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  const [action] = actionsFor(item.status);
  if (action === undefined || action.kind === 'accept' || action.kind === 'reject') return null;

  const needsTracking = action.kind === 'advance' && action.to === 'SHIPPED';
  const serverSaid = fieldMessage(run.error, 'trackingNumber');
  const helper = invalid ?? serverSaid;

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (needsTracking) {
      const wrong = trackingNumberError(tracking);
      setInvalid(wrong);
      if (wrong !== null) return;
    }
    onNotice(null);
    const intent: PackageIntent =
      action.kind === 'deliver'
        ? { action: 'deliver' }
        : { action: 'advance', to: action.to, ...(needsTracking ? { trackingNumber: tracking.trim() } : {}) };
    run.mutate(intent, { onError: (error) => onNotice(packageProblemNotice(error)) });
  };

  return (
    <form onSubmit={submit} noValidate className={className}>
      {needsTracking && (
        <div className="mb-[12px] max-w-[320px]">
          <TextField
            label="Tracking number"
            name="trackingNumber"
            autoComplete="off"
            value={tracking}
            invalid={helper !== undefined && helper !== null}
            {...(helper === undefined || helper === null
              ? { helper: 'Required — the buyer follows the package by this.' }
              : { helper })}
            onChange={(event) => {
              setTracking(event.target.value);
            }}
          />
        </div>
      )}
      <Button type="submit" className="w-auto!" disabled={run.isPending}>
        {run.isPending ? 'Recording…' : ACTION_LABEL(action)}
      </Button>
    </form>
  );
}
