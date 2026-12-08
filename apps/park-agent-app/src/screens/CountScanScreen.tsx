'use client';

import { Banner, Button, EmptyState, SectionLabel, TextField } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BarcodeScanner, type DetectorFactory } from '../components/BarcodeScanner';
import { ScreenFooter } from '../components/ScreenFooter';
import { scan, summarise } from '../hubs/count';
import { useCountState } from '../hubs/useCount';
import { useHub } from '../hubs/HubProvider';

/** `.logistics-card`, as the count draws it: a code and what it was matched to. */
function Entry({ code, note }: { code: string; note: string }): React.JSX.Element {
  return (
    <li className="mb-[8px] rounded-md border border-solid border-border-hairline bg-surface-primary px-[12px] py-[10px]">
      <b className="block font-mono text-[12.5px]">{code}</b>
      <span className="text-[10.5px] text-slate">{note}</span>
    </li>
  );
}

/**
 * SP-M44. Progress against the expected list. A frozen parcel is counted without being touched. Nothing here
 * writes to the server: the tally lives on the phone until the summary sends what needs sending.
 */
export function CountScanScreen({
  detectorFactory,
}: {
  detectorFactory?: DetectorFactory;
}): React.JSX.Element {
  const { assignment } = useHub();
  const { state, ready, update } = useCountState(assignment.hub.id);
  const router = useRouter();
  const [typed, setTyped] = useState('');

  if (!ready) return <div role="status" aria-label="Loading the count" />;
  if (state === null || state.sent) {
    return (
      <EmptyState
        title="No count in progress"
        body="Start a count first, then scan each parcel the hub holds."
        action={
          <Button asChild>
            <a href="/count" className="block text-center no-underline">
              Start a count
            </a>
          </Button>
        }
      />
    );
  }

  const summary = summarise(state);
  const found = state.expected.filter((parcel) => state.found.includes(parcel.id));
  const add = (reference: string): void => {
    update(scan(state, reference));
    setTyped('');
  };

  return (
    <>
      <div className="text-[12px] text-slate">
        {summary.matched} of {summary.expected} found
      </div>
      <div
        role="progressbar"
        aria-label="Parcels found"
        aria-valuemin={0}
        aria-valuemax={summary.expected}
        aria-valuenow={summary.matched}
        className="mt-[6px] mb-[12px] flex h-[6px] overflow-hidden rounded-full bg-border-hairline"
      >
        <span
          className="bg-trust-emerald"
          style={{ width: `${summary.expected === 0 ? 0 : (summary.matched / summary.expected) * 100}%` }}
        />
      </div>
      <BarcodeScanner {...(detectorFactory === undefined ? {} : { detectorFactory })} onDetect={add} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          add(typed);
        }}
        noValidate
      >
        <TextField
          label="Type a waybill or trade code"
          mono
          value={typed}
          autoComplete="off"
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
        <Button type="submit" variant="secondary" disabled={typed.trim().length < 3}>
          Add to the count
        </Button>
      </form>

      <section aria-label="Found">
        <SectionLabel>Found</SectionLabel>
        {found.length === 0 ? (
          <p className="mb-[14px] text-[12px] text-slate">Nothing scanned yet.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {found.map((parcel) => (
              <Entry
                key={parcel.id}
                code={parcel.tradeCode ?? parcel.waybill ?? 'Parcel'}
                note={parcel.frozen ? 'Frozen · counted, not opened' : 'Matched'}
              />
            ))}
          </ul>
        )}
      </section>
      {state.extras.length > 0 && (
        <section aria-label="Not on our list">
          <SectionLabel>Not on our list</SectionLabel>
          <ul className="m-0 list-none p-0">
            {state.extras.map((code) => (
              <Entry key={code} code={code} note="We don’t expect this here" />
            ))}
          </ul>
        </section>
      )}
      <section aria-label="Still to find">
        <SectionLabel>Still to find ({summary.missing.length})</SectionLabel>
        {summary.missing.length === 0 ? (
          <Banner tone="success">Every parcel the hub is expected to hold has been found.</Banner>
        ) : (
          <ul className="m-0 list-none p-0">
            {summary.missing.map((parcel) => (
              <Entry
                key={parcel.id}
                code={parcel.tradeCode ?? parcel.waybill ?? 'Parcel'}
                note={parcel.frozen ? 'Frozen · count it without opening' : 'Not scanned yet'}
              />
            ))}
          </ul>
        )}
      </section>
      <ScreenFooter>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            router.push('/count/summary');
          }}
        >
          Finish the count
        </Button>
      </ScreenFooter>
    </>
  );
}
