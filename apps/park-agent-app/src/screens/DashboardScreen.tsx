'use client';

import { Banner, Button, EmptyState, SectionLabel, Skeleton } from '@komtru/ui-kit';
import { ScreenFooter } from '../components/ScreenFooter';
import { StatCell } from '../components/StatCell';
import { ParcelRow } from '../components/ParcelRow';
import { groupParcels } from '../hubs/dashboard';
import { parcelsOf, useAgentParcels, useHub, useRecentHandovers } from '../hubs/HubProvider';
import { useOnline } from '../queue/ActionProvider';

const SECTIONS = [
  { key: 'arriving', label: 'Arriving', empty: 'Nothing is on its way to this hub right now.' },
  { key: 'awaitingPickup', label: 'Awaiting pickup', empty: 'No parcel is waiting for collection.' },
  { key: 'exceptions', label: 'Exceptions', empty: 'No parcel is on hold.' },
  { key: 'handoverLog', label: 'Handover log', empty: 'No parcel has been handed over yet.' },
] as const;

/** U1. Arriving, Awaiting pickup, Exceptions, then the handover log: that order is fixed. No money anywhere. */
export function DashboardScreen(): React.JSX.Element {
  const { assignment, can } = useHub();
  const parcels = useAgentParcels();
  const handovers = useRecentHandovers();
  const online = useOnline();
  const hubId = assignment.hub.id;

  let body: React.ReactNode;
  if (parcels.isPending) {
    body = (
      <div role="status" aria-label="Loading parcels">
        <Skeleton lines={4} />
      </div>
    );
  } else if (parcels.isError && parcels.data === undefined) {
    body = (
      <EmptyState
        tone="error"
        title={online ? "We couldn't load your parcels" : "You're offline"}
        body={
          online
            ? 'Try again in a moment. Nothing you have logged is lost.'
            : 'Parcels load when you have a line. What you log meanwhile is kept and sent later.'
        }
        action={
          <Button
            type="button"
            onClick={() => {
              void parcels.refetch();
            }}
          >
            Try again
          </Button>
        }
      />
    );
  } else {
    const all = parcelsOf(parcels.data);
    const groups = {
      ...groupParcels(all, hubId),
      handoverLog: groupParcels(parcelsOf(handovers.data), hubId).handoverLog,
    };
    const total = parcels.data?.total ?? all.length;
    const handoverShown = groups.handoverLog.slice(0, 5);
    body = (
      <>
        {parcels.isError && (
          <Banner tone="warning" title="Showing what we last loaded">
            We could not refresh just now, so these parcels may be out of date.
          </Banner>
        )}
        {total > all.length && (
          <Banner tone="info">
            Showing the latest {all.length} parcels of {total}.
          </Banner>
        )}
        <div className="mb-[16px] grid grid-cols-3 gap-[8px]">
          <StatCell label="Arriving" value={groups.arriving.length} />
          <StatCell label="Awaiting pickup" value={groups.awaitingPickup.length} />
          <StatCell label="Exceptions" value={groups.exceptions.length} />
        </div>
        {SECTIONS.map(({ key, label, empty }) => {
          const rows = key === 'handoverLog' ? handoverShown : groups[key];
          return (
            <section key={key} aria-label={label}>
              <SectionLabel>{label}</SectionLabel>
              {key === 'handoverLog' && handovers.isError ? (
                <p className="mb-[14px] text-[12px] text-slate">
                  The handover log did not load. Try again in a moment.
                </p>
              ) : rows.length === 0 ? (
                <p className="mb-[14px] text-[12px] text-slate">{empty}</p>
              ) : (
                rows.map((parcel) => <ParcelRow key={parcel.id} parcel={parcel} />)
              )}
            </section>
          );
        })}
        <nav aria-label="Hub tools" className="mb-[14px] flex flex-wrap gap-x-[16px] gap-y-[6px] text-[12px]">
          <a href="/handovers">See the full handover log</a>
          <a href="/scan">Scan a parcel</a>
          <a href="/count">Count the hub</a>
        </nav>
      </>
    );
  }

  return (
    <>
      {body}
      {(can.receive || can.raiseIncident) && (
        <ScreenFooter>
          <nav aria-label="Hub actions" className="flex flex-col gap-[8px]">
            {can.receive && (
              <Button asChild>
                <a href="/arrival" className="block text-center no-underline">
                  Log an arriving parcel
                </a>
              </Button>
            )}
            {can.raiseIncident && (
              <Button asChild variant="secondary">
                <a href="/incident" className="block text-center no-underline">
                  Report an incident
                </a>
              </Button>
            )}
          </nav>
        </ScreenFooter>
      )}
    </>
  );
}
