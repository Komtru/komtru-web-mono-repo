/** `.stat2x2 .s-cell`: a count and what it counts. */
export function StatCell({
  label,
  value,
  note,
}: {
  label: string;
  value: number;
  note?: string;
}): React.JSX.Element {
  return (
    <div className="rounded-md border border-solid border-border-hairline bg-surface-primary p-[11px]">
      <div className="text-[9.5px] tracking-[.03em] text-slate uppercase">{label}</div>
      <div className="mt-[3px] font-mono text-[16px] font-semibold">{value}</div>
      {note !== undefined && (
        <div className="mt-[2px] text-[9.5px] font-semibold text-warning-on-soft">{note}</div>
      )}
    </div>
  );
}
