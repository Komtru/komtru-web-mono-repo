'use client';

import { Banner, Button, Skeleton } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { ScreenError } from '../components/ScreenError';
import { ScreenFooter } from '../components/ScreenFooter';
import { StatCell } from '../components/StatCell';
import { clearCount, loadLast, startCount, summarise } from '../hubs/count';
import { useCountState, useHeldParcels } from '../hubs/useCount';
import { useHub } from '../hubs/HubProvider';

const STEPS = [
  { title: 'Scan each parcel', sub: "Don't open any" },
  { title: 'Note anything missing or extra', sub: 'Honestly; it protects you' },
  { title: 'Save the count', sub: 'Kept on this phone; a missing parcel is reported' },
] as const;

/**
 * SP-M43. A weekly check of what the hub physically holds against what Komtru expects. The expected list is the
 * parcels in this hub's custody, read from the server when the count starts and kept on the phone for its
 * length. The reference's "Items" and "Returns" split is "Held" and "Frozen" here: Park has no returns custody.
 */
export function CountStartScreen(): React.JSX.Element {
  const { assignment } = useHub();
  const hubId = assignment.hub.id;
  const held = useHeldParcels(hubId);
  const { state, ready, update } = useCountState(hubId);
  const router = useRouter();

  if (held.pending || !ready) {
    return (
      <div role="status" aria-label="Loading what the hub holds">
        <Skeleton lines={4} />
      </div>
    );
  }
  if (held.failed) return <ScreenError what="what the hub holds" onRetry={held.refetch} />;

  const fresh = startCount(hubId, held.held);
  const summary = summarise(fresh);
  const last = loadLast(hubId);
  const inProgress = state !== null && !state.sent ? state : null;
  const begin = (): void => {
    update(fresh);
    router.push('/count/scan');
  };

  return (
    <>
      <h2 className="mb-[3px] font-display text-[19px] font-semibold tracking-[-.01em]">Weekly count</h2>
      <p className="mb-[16px] text-[12.5px] leading-[1.55] text-slate">
        Check what the hub holds against what Komtru expects.
      </p>
      {held.truncated && (
        <Banner tone="info">
          Showing the first 100 parcels of each kind. Count those, then count again.
        </Banner>
      )}
      <div className="mb-[16px] grid grid-cols-2 gap-[8px]">
        <StatCell label="Expected" value={summary.expected} />
        <StatCell label="Held" value={summary.expected - summary.frozen} />
        <StatCell label="Frozen" value={summary.frozen} />
      </div>
      <ol className="m-0 mb-[14px] list-none p-0">
        {STEPS.map((step, index) => (
          <li key={step.title} className="mb-[10px] flex gap-[10px]">
            <span
              aria-hidden
              className={`mt-[3px] h-[10px] w-[10px] shrink-0 rounded-full ${index === 0 ? 'bg-trust-indigo' : 'bg-border-hairline'}`}
            />
            <span>
              <b className="block text-[12.5px]">{step.title}</b>
              <span className="text-[10.5px] text-slate">{step.sub}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mb-[14px] flex items-center justify-between rounded-md border border-solid border-border-hairline bg-surface-primary px-[12px] py-[11px] text-[12px]">
        <span className="text-slate">Last counted</span>
        <span className="font-semibold">
          {last === null
            ? 'Not on this phone yet'
            : `${last.on} · ${last.allMatched ? 'all matched' : `${String(last.differences)} ${last.differences === 1 ? 'difference' : 'differences'}`}`}
        </span>
      </div>
      <ScreenFooter>
        <div className="flex flex-col gap-[8px]">
          {inProgress !== null && (
            <Button asChild>
              <a href="/count/scan" className="block text-center no-underline">
                Continue counting ({inProgress.found.length} of {inProgress.expected.length})
              </a>
            </Button>
          )}
          <Button
            type="button"
            variant={inProgress === null ? 'primary' : 'secondary'}
            onClick={() => {
              if (inProgress !== null) clearCount(hubId);
              begin();
            }}
          >
            {inProgress === null ? 'Start counting' : 'Start again'}
          </Button>
        </div>
      </ScreenFooter>
    </>
  );
}
