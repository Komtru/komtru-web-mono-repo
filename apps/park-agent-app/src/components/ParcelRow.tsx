'use client';

import type { ParkParcel } from '@komtru/api-client';
import { Chip } from '@komtru/ui-kit';
import { chipFor } from '../hubs/dashboard';

/** The time the server last touched the parcel, as the server returned it. The client asserts no time of its own. */
export function formatServerTime(iso: string): string {
  return new Date(iso).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });
}

/** `.hub-parcel-row`: the trade code, what state it is in, and when it last moved. A link to the parcel. */
export function ParcelRow({ parcel }: { parcel: ParkParcel }): React.JSX.Element {
  const chip = chipFor(parcel);
  return (
    <a
      href={`/parcels/${parcel.id}`}
      className="mb-[10px] block rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px] text-midnight-text no-underline"
    >
      <div className="mb-[6px] flex items-start justify-between gap-[8px]">
        <span className="font-mono text-[13px] font-semibold">{parcel.tradeCode ?? 'No trade code'}</span>
        <Chip tone={chip.tone}>{chip.label}</Chip>
      </div>
      <div className="text-[11px] text-slate">Updated {formatServerTime(parcel.updatedAt)}</div>
    </a>
  );
}
