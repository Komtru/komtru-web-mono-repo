import { formatServerTime } from './ParcelRow';

/** `.listing-row-mini`: a trade code, that it was handed over, and the time the SERVER recorded. No amount. */
export function HandoverRow({
  tradeCode,
  releasedAt,
}: {
  tradeCode: string | null;
  releasedAt: string;
}): React.JSX.Element {
  return (
    <li className="mb-[8px] flex items-center justify-between gap-[10px] rounded-md border border-solid border-border-hairline bg-surface-primary px-[12px] py-[11px]">
      <div className="min-w-0">
        <div className="truncate text-[12.5px] font-semibold">
          <span className="font-mono">{tradeCode ?? 'A parcel'}</span> handed over
        </div>
        <div className="text-[10.5px] text-slate">{formatServerTime(releasedAt)}</div>
      </div>
    </li>
  );
}
