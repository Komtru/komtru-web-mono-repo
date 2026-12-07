// @vitest-environment jsdom
// F-038 (AC5, SR1, SR2): leaving a review, rating the buyer, and the one public response.
//
// What these prove, in order of what the feature is for:
//   * the form appears only while the PLATFORM says the rating is on offer, and the window it shows is the
//     platform's `windowClosesAt` — nothing here works a window out from a completion date;
//   * every refusal the platform can answer with is said in its own terms, not as "something went wrong";
//   * one response per review, and the control is gone once there is one.
import { ProblemError } from '@komtru/api-client';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LeaveReview } from '../src/trade/review/LeaveReview';
import { RespondToReview } from '../src/trade/review/RespondToReview';
import { reviewInvite } from '../src/trade/review/ReviewOffer';
import { expectNoAxeViolations } from './axe';
import {
  SHELL_RULES,
  answerWith,
  callsTo,
  id,
  ratingRead,
  ratingReceived,
  renderWithApi,
  workspaceTrade,
  type CallFn,
} from './support/workspace';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const TRADE = id(1);

const serve = (rating: unknown, role: 'BUYER' | 'SELLER' = 'BUYER', trade?: unknown) =>
  answerWith(api.call, {
    'GET /trades/:id': trade ?? workspaceTrade('SETTLED', role),
    'GET /trades/:id/rating': rating,
    'POST /trades/:id/rate': {
      id: id(300),
      stars: 5,
      createdAt: '2026-12-04T09:00:00.000Z',
      windowClosesAt: '2026-12-13T09:00:00.000Z',
    },
    'POST /ratings/:id/respond': {
      ratingId: id(300),
      body: 'Thanks for the patience',
      createdAt: '2026-12-04T09:00:00.000Z',
    },
  });

/**
 * A refusal in the shape the API really sends one. `detail` is OMITTED when the platform did not send one —
 * `platform/errors.ts` writes the member conditionally — because a fixture that always carries a detail cannot
 * see the bug where the platform sends none: `problemMessage` answers a bare CONFLICT with the trade-terms
 * sentence, which is false on a review screen. The title is deliberately not the server's sentence: the apps
 * never read a title (`format.ts`), because it is copy the backend may reword.
 */
const problem = (code: string, detail?: string, status = 409) =>
  new ProblemError(
    {
      type: 'about:blank',
      title: 'Reworded title',
      status,
      code,
      ...(detail === undefined ? {} : { detail }),
    },
    { status, requestId: undefined, replayed: false, retryAfterMs: undefined, rateLimit: undefined },
    false,
  );

describe('Leave a Review (AC5)', () => {
  it('reviews the seller on a completed trade, with the window the platform named', async () => {
    serve(ratingRead());
    const { container } = renderWithApi(api.call, <LeaveReview id={TRADE} />);
    expect(
      await screen.findByText(/Reviewing a completed trade with Amaka B\.: Apple iPhone 13 Pro/),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Leave a Review' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'How did this go?' })).toBeTruthy();
    expect(screen.getByText(/It can’t be changed once it is posted\. Open until 13 Dec\./)).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);

    // Nothing may be posted before a rating is chosen: the platform takes 1 to 5, not "no opinion".
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Submit review' }).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('5 out of 5 stars'));
    fireEvent.change(screen.getByLabelText('Tell other buyers what happened (optional)'), {
      target: { value: '  Item matched the listing exactly, shipped same day.  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));

    expect(await screen.findByText('Review posted')).toBeTruthy();
    expect(callsTo(api.call, 'POST', '/trades/:id/rate')[0]?.body).toEqual({
      stars: 5,
      comment: 'Item matched the listing exactly, shipped same day.',
    });
  });

  it('sends no comment at all rather than an empty one', async () => {
    serve(ratingRead());
    renderWithApi(api.call, <LeaveReview id={TRADE} />);
    fireEvent.click(await screen.findByLabelText('3 out of 5 stars'));
    fireEvent.change(screen.getByLabelText('Tell other buyers what happened (optional)'), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    await waitFor(() => {
      expect(callsTo(api.call, 'POST', '/trades/:id/rate')[0]?.body).toEqual({ stars: 3, comment: null });
    });
  });

  it('shows the platform’s own words when it refuses the post', async () => {
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'BUYER'),
      'GET /trades/:id/rating': ratingRead(),
      'POST /trades/:id/rate': problem('CONFLICT', 'You have already rated this trade'),
    });
    renderWithApi(api.call, <LeaveReview id={TRADE} />);
    fireEvent.click(await screen.findByLabelText('4 out of 5 stars'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('You have already rated this trade')).toBeTruthy();
  });

  /* A 409 with no sentence of its own must not borrow the trade-terms one. `problemMessage` answers every
     CONFLICT with "The terms changed while you were looking. We loaded the latest." — true on a proposal, a
     lie here, where there are no terms on the screen and nothing was reloaded. */
  it('never tells someone the terms changed when a rating is refused', async () => {
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'BUYER'),
      'GET /trades/:id/rating': ratingRead(),
      'POST /trades/:id/rate': problem('CONFLICT'),
    });
    renderWithApi(api.call, <LeaveReview id={TRADE} />);
    fireEvent.click(await screen.findByLabelText('4 out of 5 stars'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toMatch(/terms changed/i);
    expect(alert.textContent).toMatch(/already/i);
  });

  /* Each refusal is the platform's, and each is said as itself. This is the whole of AC5's "shows what the
     server refuses rather than guessing". */
  it('names which rule closed it, and offers no form', async () => {
    const cases = [
      ['ALREADY_RATED', /You have already reviewed this trade/],
      ['WINDOW_CLOSED', /The time to rate this trade has passed/],
      ['NOT_COMPLETED', /This trade isn’t finished yet/],
    ] as const;
    for (const [refusal, says] of cases) {
      serve(ratingRead({ canRate: false, refusal }));
      renderWithApi(api.call, <LeaveReview id={TRADE} />);
      expect(await screen.findByText(says)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Submit review' })).toBeNull();
      cleanup();
    }
  });

  it('shows a person who has rated what they said, and the way to their passport', async () => {
    serve(
      ratingRead({
        canRate: false,
        refusal: 'ALREADY_RATED',
        given: { id: id(300), stars: 5, comment: 'Shipped same day', createdAt: '2026-12-01T09:00:00.000Z' },
      }),
    );
    const { container } = renderWithApi(api.call, <LeaveReview id={TRADE} />);
    expect(await screen.findByLabelText('5 out of 5 stars')).toBeTruthy();
    expect(screen.getByText('“Shipped same day”')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See their Trust Passport' })).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  /**
   * The read the post invalidates comes back saying the rating is no longer on offer — which is exactly what
   * the server does, and what every fixture here used to hide by answering the same thing twice.
   *
   * It is a regression test for a bug F-038's local walk found on 2026-12-07 and no unit test could: `posted`
   * lived inside the form, `Offer` swapped the form for the already-rated screen when `canRate` flipped, and
   * the state holding "this person just posted" was unmounted with it. A buyer who had written a review was
   * shown "You have already reviewed this trade" — a refusal — in place of their confirmation.
   */
  it('still confirms the post when the read it invalidates comes back already-rated', async () => {
    let posted = false;
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'BUYER'),
      'GET /trades/:id/rating': () =>
        posted
          ? ratingRead({
              canRate: false,
              refusal: 'ALREADY_RATED',
              given: {
                id: id(300),
                stars: 5,
                comment: 'Shipped same day.',
                createdAt: '2026-12-04T09:00:00.000Z',
              },
            })
          : ratingRead(),
      'POST /trades/:id/rate': () => {
        posted = true;
        return {
          id: id(300),
          stars: 5,
          createdAt: '2026-12-04T09:00:00.000Z',
          windowClosesAt: '2026-12-13T09:00:00.000Z',
        };
      },
    });
    renderWithApi(api.call, <LeaveReview id={TRADE} />);
    fireEvent.click(await screen.findByLabelText('5 out of 5 stars'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));

    expect(await screen.findByText('Review posted')).toBeTruthy();
    // And it STAYS. The refetch lands after the confirmation, and must not replace it.
    await waitFor(() => {
      expect(callsTo(api.call, 'GET', '/trades/:id/rating').length).toBeGreaterThan(1);
    });
    expect(screen.getByText('Review posted')).toBeTruthy();
    expect(screen.queryByText(/You have already reviewed this trade/)).toBeNull();
  });
});

describe('Rate This Buyer (SR1)', () => {
  it('is the same thing from the seller’s side, in the seller’s words', async () => {
    serve(ratingRead({ yourRole: 'SELLER' }), 'SELLER');
    const { container } = renderWithApi(api.call, <LeaveReview id={TRADE} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Rate This Buyer' })).toBeTruthy();
    expect(screen.getByText(/this builds their Trust Profile the same way/)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'How was this buyer to deal with?' })).toBeTruthy();
    expect(screen.getByLabelText('Anything else? (optional)')).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);

    fireEvent.click(screen.getByLabelText('4 out of 5 stars'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit rating' }));
    expect(await screen.findByText('Rating posted')).toBeTruthy();
  });
});

describe('Respond to a Review (SR2)', () => {
  it('posts the one public response to the review received here', async () => {
    serve(
      ratingRead({
        yourRole: 'SELLER',
        canRate: false,
        refusal: 'ALREADY_RATED',
        received: ratingReceived(),
      }),
      'SELLER',
    );
    const { container } = renderWithApi(api.call, <RespondToReview id={TRADE} />);
    expect(await screen.findByText('Tunde A.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Respond to Review' })).toBeTruthy();
    expect(screen.getByText(/Wrong colour arrived/)).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Post response' }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Your public response'), {
      target: { value: ' Thanks for the patience ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Post response' }));
    expect(await screen.findByText('Response posted')).toBeTruthy();
    expect(callsTo(api.call, 'POST', '/ratings/:id/respond')[0]).toMatchObject({
      params: { id: id(300) },
      body: { body: 'Thanks for the patience' },
    });
  });

  it('draws no second response once there is one, and says the rule', async () => {
    serve(
      ratingRead({
        yourRole: 'SELLER',
        canRate: false,
        refusal: 'ALREADY_RATED',
        received: ratingReceived({
          response: { body: 'Glad we sorted it', createdAt: '2026-11-28T09:00:00.000Z' },
        }),
      }),
      'SELLER',
    );
    renderWithApi(api.call, <RespondToReview id={TRADE} />);
    expect(await screen.findByText(/Each review gets one response/)).toBeTruthy();
    expect(screen.getByText('Glad we sorted it')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Post response' })).toBeNull();
  });

  it('says there is nothing to answer when nobody has reviewed this trade', async () => {
    serve(ratingRead({ yourRole: 'SELLER' }), 'SELLER');
    renderWithApi(api.call, <RespondToReview id={TRADE} />);
    expect(await screen.findByText(/Nobody has reviewed you on this trade/)).toBeTruthy();
  });

  it('shows the platform’s own words when it refuses a second response', async () => {
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'SELLER'),
      'GET /trades/:id/rating': ratingRead({ yourRole: 'SELLER', received: ratingReceived() }),
      'POST /ratings/:id/respond': problem('CONFLICT', 'You have already responded to this rating'),
    });
    renderWithApi(api.call, <RespondToReview id={TRADE} />);
    fireEvent.change(await screen.findByLabelText('Your public response'), { target: { value: 'Thanks' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post response' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('You have already responded to this rating')).toBeTruthy();
  });

  /* As AC5: there are no terms anywhere near this screen. */
  it('never tells someone the terms changed when a response is refused', async () => {
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'SELLER'),
      'GET /trades/:id/rating': ratingRead({ yourRole: 'SELLER', received: ratingReceived() }),
      'POST /ratings/:id/respond': problem('CONFLICT'),
    });
    renderWithApi(api.call, <RespondToReview id={TRADE} />);
    fireEvent.change(await screen.findByLabelText('Your public response'), { target: { value: 'Thanks' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post response' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toMatch(/terms changed/i);
    expect(alert.textContent).toMatch(/already/i);
  });

  /** The same regression as AC5's, on the screen whose read gains a response rather than losing an offer. */
  it('still confirms the response when the read it invalidates comes back answered', async () => {
    let answered = false;
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'SELLER'),
      'GET /trades/:id/rating': () =>
        ratingRead({
          yourRole: 'SELLER',
          canRate: false,
          refusal: 'ALREADY_RATED',
          received: ratingReceived(
            answered
              ? { response: { body: 'Thanks for the patience', createdAt: '2026-12-04T09:00:00.000Z' } }
              : {},
          ),
        }),
      'POST /ratings/:id/respond': () => {
        answered = true;
        return { ratingId: id(300), body: 'Thanks for the patience', createdAt: '2026-12-04T09:00:00.000Z' };
      },
    });
    renderWithApi(api.call, <RespondToReview id={TRADE} />);
    fireEvent.change(await screen.findByLabelText('Your public response'), {
      target: { value: 'Thanks for the patience' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Post response' }));

    expect(await screen.findByText('Response posted')).toBeTruthy();
    await waitFor(() => {
      expect(callsTo(api.call, 'GET', '/trades/:id/rating').length).toBeGreaterThan(1);
    });
    expect(screen.getByText('Response posted')).toBeTruthy();
  });
});

// Pure, and the reason the entry point can be trusted to disappear: every caller asks this one function.
describe('what a finished trade offers', () => {
  it('offers the review while the platform says so, and nothing once it does not', () => {
    expect(reviewInvite(ratingRead(), TRADE)).toMatchObject({
      label: 'Leave a review',
      href: `/trade/${TRADE}/review`,
    });
    expect(reviewInvite(ratingRead({ yourRole: 'SELLER' }), TRADE)?.label).toBe('Rate this buyer');
    for (const refusal of ['ALREADY_RATED', 'WINDOW_CLOSED', 'NOT_COMPLETED'] as const) {
      expect(reviewInvite(ratingRead({ canRate: false, refusal }), TRADE), refusal).toBeNull();
    }
  });

  it('offers the one response instead when the review received is unanswered, and nothing when it is answered', () => {
    const over = { canRate: false, refusal: 'ALREADY_RATED' as const };
    expect(reviewInvite(ratingRead({ ...over, received: ratingReceived() }), TRADE)).toMatchObject({
      label: 'Respond to the review',
      href: `/trade/${TRADE}/review/respond`,
    });
    expect(
      reviewInvite(
        ratingRead({
          ...over,
          received: ratingReceived({ response: { body: 'x', createdAt: '2026-11-28T09:00:00.000Z' } }),
        }),
        TRADE,
      ),
    ).toBeNull();
  });

  it('names the platform’s window and never computes one', () => {
    expect(reviewInvite(ratingRead(), TRADE)?.body).toContain('Open until 13 Dec');
    expect(reviewInvite(ratingRead({ windowClosesAt: null }), TRADE)?.body).not.toContain('Open until');
  });
});
