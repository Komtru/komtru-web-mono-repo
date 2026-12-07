// The right-hand rail every Desktop · 08 · Issues & resolution screen carries (F-070, DX-24–DX-30).
//
// All seven desktop drawings are the same shape: what you are doing in the main column, and beside
// it a rail that answers the two questions a person in a dispute actually has — *where is my money*
// and *what happens next*. The reference repeats the "Financial state" block verbatim on DX-25,
// DX-26 and DX-27, so it is written once here rather than three times at three widths.
//
// **Nothing here invents a money fact.** Every value is passed in by the screen from what the
// platform answered for this case. A rail that said "Protected" on a case where the refund had
// already gone out would be worse than no rail at all, so the rows are explicit arguments and
// there is no default.

/**
 * One block of the rail.
 *
 * **One DOM, two drawings.** Below `md` the reference draws these as the labelled sections the
 * phone screens already use; from `md` up they are its `.dweb-panel` — a hairline card. The
 * tempting way to write that is two subtrees behind `md:hidden` / `hidden md:block`, and it is
 * wrong for the same reason `ResponsiveAppShell` refuses it for `<main>`: it puts the content in
 * the document twice. `display:none` keeps the hidden copy out of the accessibility tree at
 * runtime, so the cost is invisible until something enumerates the DOM rather than the rendering
 * — and two things do. jsdom has no CSS at all, so every test querying a rail string gets "found
 * multiple elements"; and `Ctrl+F`, copy-and-paste and page translation all see both copies.
 *
 * So the element is written once and only its treatment changes at the breakpoint. The heading is
 * `SectionLabel`'s small caps below `md` and the panel's 13px heading above it — one `<h2>`, which
 * is also the only way the rail has one heading per block rather than two.
 */
export function RailBlock({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section className="min-w-0 md:rounded-md md:border md:border-solid md:border-border-hairline md:bg-surface-primary md:p-[16px]">
      <h2 className="mb-[8px] mt-[18px] text-[11px] font-bold uppercase tracking-[.04em] text-slate first:mt-0 md:mb-[10px] md:mt-0 md:text-[13px] md:font-semibold md:normal-case md:tracking-normal md:text-midnight-text">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The rail itself: its blocks, spaced. Pass it to `Frame`'s `aside`. */
export function CaseRail({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="flex flex-col gap-[14px] md:gap-[16px]">{children}</div>;
}

/**
 * The reference's "Financial state" block — where the money stands while the case runs.
 *
 * Three rows, because three things can be separately true: the escrow is still held, a refund has
 * or has not been issued, and the seller's payout is held or released. The strings are the
 * screen's, read from the case; this only draws them.
 *
 * It deliberately does NOT use `TermList`: a rail block is already a labelled group, and nesting a
 * second `aria-label` inside it would announce "Financial state, Financial state". The rows are a
 * plain description list, which is what they are.
 */
export function FinancialState({
  funds,
  refund,
  payout,
}: {
  funds: string;
  refund: string;
  payout: string;
}): React.JSX.Element {
  return (
    <RailBlock title="Financial state">
      <dl className="m-0 flex flex-col gap-[6px]">
        <MoneyRow label="Funds">{funds}</MoneyRow>
        <MoneyRow label="Refund">{refund}</MoneyRow>
        <MoneyRow label="Seller payout">{payout}</MoneyRow>
      </dl>
    </RailBlock>
  );
}

function MoneyRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-[10px]">
      <dt className="text-[12.5px] text-slate">{label}</dt>
      <dd className="m-0 max-w-[60%] text-right text-[12.5px] font-semibold text-midnight-text">
        {children}
      </dd>
    </div>
  );
}
