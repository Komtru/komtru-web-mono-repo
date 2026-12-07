'use client';

// RX-03, RX-04, RX-06, RX-08, RX-09, RX-18 and RX-19: the steps of a TRACKED return. Each needs platform state that
// does not exist — a return record with a Return Code and a due date, a Park hub intake (F-036, on F-061/F-062), a
// courier pickup booking, and a seller check that releases or pauses the refund. The last is also a money rule no
// document decides: Q10 issues the refund at agreement. So each address answers honestly instead of drawing a
// return Komtru is not running, and links back to the return it does have.
//
// DESKTOP AND TABLET (F-070). One honest sentence and the way back; it takes the wider centred column the rest of
// the return track uses, and has no second column because it has no second thing to say.
import { ActionStack, Button, NoteBanner } from '@komtru/ui-kit';
import { Frame } from '../delivery/parts';
import { returnHref } from '../dispute/routes';
import { NOT_TRACKED } from './words';

/** The step names, keyed by the last segment of the address, with what each would do when it exists. */
export const RETURN_STEPS: Readonly<Record<string, { screen: string; title: string; would: string }>> = {
  'hand-over': {
    screen: 'RX-03',
    title: 'Hand It Over',
    would: 'Here you would photograph the item and show a Return Code at the hub.',
  },
  status: {
    screen: 'RX-04',
    title: 'Return in Transit',
    would: 'Here you would follow the parcel back to the seller.',
  },
  check: {
    screen: 'RX-06',
    title: 'Check the Return',
    would: 'Here the seller would check the returned item against the one on record.',
  },
  review: {
    screen: 'RX-08',
    title: 'Return Under Review',
    would: 'Here you would follow a review of a problem the seller reported with the return.',
  },
  closed: {
    screen: 'RX-09',
    title: 'Return Window Closed',
    would: 'Here you would be told a return window had lapsed.',
  },
  receipt: {
    screen: 'RX-18',
    title: 'Return Receipt',
    would: 'Here you would find the hub’s receipt for a return you dropped off.',
  },
  courier: {
    screen: 'RX-19',
    title: 'Pickup Booked',
    would: 'Here you would see a courier pickup booked for your return.',
  },
};

export function ReturnNotTracked({ id, step }: { id: string; step: string }): React.JSX.Element {
  const known = Object.hasOwn(RETURN_STEPS, step) ? RETURN_STEPS[step] : undefined;
  return (
    <Frame title={known?.title ?? 'Return'} id={id} wide>
      {known === undefined ? (
        <p role="status" className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
          There is no such step in a return.
        </p>
      ) : (
        <NoteBanner title="Not available yet">
          {`${known.would} ${NOT_TRACKED} Return shipping is arranged between the buyer and the seller, and the refund began when you agreed.`}
        </NoteBanner>
      )}
      <ActionStack className="md:flex-row md:justify-end">
        <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
          <a href={returnHref(id)}>Back to the return</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
