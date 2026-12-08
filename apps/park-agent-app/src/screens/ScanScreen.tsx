'use client';

import { Banner, Button, EmptyState, Skeleton, TextField } from '@komtru/ui-kit';
import { useState } from 'react';
import { BarcodeScanner, type DetectorFactory } from '../components/BarcodeScanner';
import { ScreenError } from '../components/ScreenError';
import { ScreenFooter } from '../components/ScreenFooter';
import { findByReference } from '../hubs/dashboard';
import { parcelsOf, useAgentParcels, useHub } from '../hubs/HubProvider';

/**
 * SP-M30. Scan the waybill instead of typing it; the match is shown before anything is logged. The match is
 * made against the parcels this hub already expects, never against the client's idea of a hub. A code the hub
 * does not expect is said plainly rather than logged: "Log arrival" is the only thing that changes anything, and
 * it goes through U2's own queued write.
 */
export function ScanScreen({ detectorFactory }: { detectorFactory?: DetectorFactory }): React.JSX.Element {
  const { can, assignment } = useHub();
  const parcels = useAgentParcels();
  const [reference, setReference] = useState('');

  // Offline at first load a query is held "paused", neither pending nor errored: say so instead of a skeleton.
  const unreachable = parcels.data === undefined && (parcels.isError || parcels.fetchStatus === 'paused');
  if (parcels.isPending && !unreachable) {
    return (
      <div role="status" aria-label="Loading parcels">
        <Skeleton lines={3} />
      </div>
    );
  }
  if (unreachable) {
    return (
      <ScreenError
        what="your parcels"
        onRetry={() => {
          void parcels.refetch();
        }}
      />
    );
  }
  if (parcels.isPending) {
    return (
      <div role="status" aria-label="Loading parcels">
        <Skeleton lines={3} />
      </div>
    );
  }

  const here = parcelsOf(parcels.data).filter((parcel) => parcel.hubId === assignment.hub.id);
  const match = findByReference(here, reference);
  const typed = reference.trim().length >= 3;

  return (
    <>
      <BarcodeScanner
        {...(detectorFactory === undefined ? {} : { detectorFactory })}
        onDetect={setReference}
      />
      <TextField
        label="Waybill or trade code"
        mono
        value={reference}
        autoComplete="off"
        onChange={(event) => {
          setReference(event.target.value);
        }}
        helper="Scanned codes appear here. You can also type one."
      />
      {match !== undefined && (
        <div
          role="status"
          className="mb-[10px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px]"
        >
          <b className="block font-mono text-[13px]">{match.tradeCode ?? 'Parcel'} · matched</b>
          <span className="text-[11px] text-slate">
            {match.waybill === null ? 'No waybill on record' : `Waybill ${match.waybill}`}
          </span>
        </div>
      )}
      {match === undefined && typed && (
        <Banner tone="warning" title="Not expected at this hub">
          No parcel with that code is expected here. Check the code, or ask the sender to confirm the hub.
        </Banner>
      )}
      {!typed && (
        <EmptyState title="Scan or type a code" body="The match is shown here before you log anything." />
      )}
      <p className="mt-[6px] text-[11.5px] leading-[1.6] text-trust-gray">
        Check the seal and the waybill before logging the arrival.
      </p>
      <ScreenFooter>
        <div className="flex flex-col gap-[8px]">
          {can.receive &&
            (match === undefined ? (
              <Button type="button" disabled>
                Log arrival
              </Button>
            ) : (
              <Button asChild>
                <a
                  href={`/arrival?reference=${encodeURIComponent(match.tradeCode ?? reference.trim())}`}
                  className="block text-center no-underline"
                >
                  Log arrival
                </a>
              </Button>
            ))}
          <Button asChild variant="secondary">
            <a href="/arrival" className="block text-center no-underline">
              Type the code instead
            </a>
          </Button>
        </div>
      </ScreenFooter>
    </>
  );
}
