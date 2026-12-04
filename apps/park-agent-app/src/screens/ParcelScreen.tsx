'use client';

import { getParkAgentParcel, listParkAgentParcelEvents, type ParkPinState } from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { Button, Chip, EmptyState, SectionLabel, Skeleton, TermList, TermRow } from '@komtru/ui-kit';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { formatServerTime } from '../components/ParcelRow';
import { chipFor } from '../hubs/dashboard';
import { useHub } from '../hubs/HubProvider';
import { EVENT_LABEL } from '../hubs/incident';
import { canInspectParcel, canReleaseParcel, canReportOnParcel } from '../hubs/permissions';
import { PARK_QUERY_ROOT } from '../queue/ActionProvider';

export const parcelKey = (id: string) => [...PARK_QUERY_ROOT, 'parcel', id] as const;

export function useParcel(id: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: parcelKey(id),
    queryFn: () => client.call(getParkAgentParcel, { params: { id } }),
    staleTime: 5_000,
  });
}

/** What a leg's PIN is, in words. Never the digits: no route returns them. */
export function pinWords(pin: ParkPinState): string {
  if (pin.locked) return 'Locked after three wrong attempts';
  if (pin.verified) return 'Checked';
  if (!pin.issued) return 'Not issued yet';
  return `Waiting, ${String(pin.attemptsRemaining)} ${pin.attemptsRemaining === 1 ? 'attempt' : 'attempts'} left`;
}

/** One parcel the hub holds: where it is, what may be done to it, and the custody timeline. */
export function ParcelScreen({ id }: { id: string }): React.JSX.Element {
  const client = useApiClient();
  const { canAt, select } = useHub();
  const parcel = useParcel(id);
  const events = useQuery({
    queryKey: [...parcelKey(id), 'events'],
    queryFn: () => client.call(listParkAgentParcelEvents, { params: { id }, query: { limit: 50 } }),
  });
  const hubId = parcel.data?.hubId;
  // The top bar names the hub the parcel is at, so the agent never reads one hub's parcel under another's name.
  useEffect(() => {
    if (hubId !== undefined) select(hubId);
  }, [hubId, select]);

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
        body="It may not be at one of your hubs, or the connection dropped. Try again."
        action={
          <Button
            type="button"
            onClick={() => {
              void parcel.refetch();
            }}
          >
            Try again
          </Button>
        }
      />
    );
  }

  const data = parcel.data;
  const can = canAt(data.hubId);
  const chip = chipFor(data);
  return (
    <>
      <div className="mb-[16px] flex items-start justify-between gap-[8px]">
        <h1 className="font-mono text-[16px] font-semibold">{data.tradeCode ?? 'No trade code'}</h1>
        <Chip tone={chip.tone}>{chip.label}</Chip>
      </div>
      <TermList aria-label="Parcel details" className="mb-[16px]">
        <TermRow label="Hub">{data.hub.name}</TermRow>
        <TermRow label="Drop-off PIN">{pinWords(data.pins.DROPOFF)}</TermRow>
        <TermRow label="Pickup PIN">{pinWords(data.pins.PICKUP)}</TermRow>
        {data.waybill !== null && <TermRow label="Waybill">{data.waybill}</TermRow>}
      </TermList>

      <div className="mb-[8px] flex flex-col gap-[8px]">
        {canInspectParcel(data, can) && (
          <Button asChild>
            <a href={`/parcels/${data.id}/inspect`} className="block text-center no-underline">
              Inspect this parcel
            </a>
          </Button>
        )}
        {/* The inspection comes first in custody order, so the handover sits under it; U4 is the screen
            that actually releases, and it re-checks the flag and the state itself. */}
        {canReleaseParcel(data, can) && (
          <Button asChild variant={canInspectParcel(data, can) ? 'secondary' : 'primary'}>
            <a href={`/parcels/${data.id}/handover`} className="block text-center no-underline">
              Hand over to the buyer
            </a>
          </Button>
        )}
        {canReportOnParcel(data, can) && (
          <Button asChild variant="secondary">
            <a href={`/incident?parcel=${data.id}`} className="block text-center no-underline">
              Report an incident
            </a>
          </Button>
        )}
      </div>

      <SectionLabel>Custody timeline</SectionLabel>
      {events.isPending ? (
        <Skeleton lines={3} />
      ) : events.isError ? (
        <p className="text-[12px] text-slate">The timeline did not load. Try again in a moment.</p>
      ) : events.data.items.length === 0 ? (
        <p className="text-[12px] text-slate">Nothing has been logged on this parcel yet.</p>
      ) : (
        <ol className="m-0 list-none p-0">
          {events.data.items.map((event) => (
            <li
              key={event.id}
              className="border-b border-solid border-border-hairline py-[9px] text-[12.5px] last:border-b-0"
            >
              <div className="flex justify-between gap-[10px]">
                <b>{EVENT_LABEL[event.kind] ?? event.kind}</b>
                <span className="text-slate">{formatServerTime(event.occurredAt)}</span>
              </div>
              {event.sealState !== null && (
                <div className="text-[11px] text-slate">Seal: {event.sealState.toLowerCase()}</div>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
