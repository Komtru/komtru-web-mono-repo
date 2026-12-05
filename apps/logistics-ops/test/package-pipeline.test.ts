// T-162's decisions, as plain functions: which actions a stage offers, what the pipeline looks like
// at each stage, and what each refusal says. The screens draw these; this suite reads them.
import { ProblemError } from '@komtru/api-client';
import type { LogisticsPackage } from '@komtru/api-client';
import { PACKAGE_PIPELINE, PACKAGE_STATUSES } from '@komtru/shared-types';
import { describe, expect, it } from 'vitest';
import {
  ACTION_LABEL,
  STATUS_CHIP,
  STATUS_FILTER_OPTIONS,
  STATUS_LABEL,
  actionsFor,
  fieldMessage,
  historyEvents,
  isTerminal,
  packageProblemNotice,
  pipelineStages,
  rejectionReasonError,
  stampFor,
  trackingNumberError,
  transitionFacts,
} from '../src/packages/pipeline';

const BASE: LogisticsPackage = {
  disclosure: 'BOARD',
  pickup: { city: 'Ikeja', state: 'Lagos', streetLine: null, landmark: null, firstName: null },
  delivery: { city: 'Jos', state: 'Plateau', streetLine: null, landmark: null, firstName: null },
  item: { size: 'Medium', description: null },
  id: '0190b0a0-0000-7000-8000-000000000001',
  tradeId: '0190b0a0-0000-7000-8000-0000000000a1',
  tradeCode: 'KT-7F2Q-4D',
  companyId: '0190b0a0-0000-7000-8000-0000000000c1',
  companyName: 'Swift Couriers',
  status: 'REQUESTED',
  trackingNumber: null,
  rejectionReason: null,
  assignedOperatorId: null,
  requestedAt: '2026-11-19T07:40:00.000Z',
  acceptedAt: null,
  rejectedAt: null,
  pickedUpAt: null,
  packagedAt: null,
  shippedAt: null,
  deliveredAt: null,
  updatedAt: '2026-11-19T07:40:00.000Z',
};

const problem = (code: string, status = 409, extra: Record<string, unknown> = {}) =>
  new ProblemError(
    { type: 'about:blank', status, code, title: code, ...extra },
    { status, requestId: undefined, replayed: false, retryAfterMs: undefined, rateLimit: undefined },
    false,
  );

describe('status vocabulary', () => {
  it('names and tones every status the platform can send', () => {
    for (const status of PACKAGE_STATUSES) {
      expect(STATUS_LABEL[status]).toBeTypeOf('string');
      expect(STATUS_CHIP[status]).toBeTypeOf('string');
    }
    expect(STATUS_LABEL.PICKED_UP).toBe('Picked up');
  });

  it('offers one filter per status plus every status, and no other', () => {
    expect(STATUS_FILTER_OPTIONS.map((option) => option.value)).toEqual(['ALL', ...PACKAGE_STATUSES]);
  });
});

describe('actionsFor', () => {
  it('puts accept and reject on a REQUESTED package, in that order', () => {
    expect(actionsFor('REQUESTED')).toEqual([{ kind: 'accept' }, { kind: 'reject' }]);
  });

  it('walks the pipeline one stage at a time and never skips', () => {
    expect(actionsFor('ACCEPTED')).toEqual([{ kind: 'advance', to: 'PICKED_UP' }]);
    expect(actionsFor('PICKED_UP')).toEqual([{ kind: 'advance', to: 'PACKAGED' }]);
    expect(actionsFor('PACKAGED')).toEqual([{ kind: 'advance', to: 'SHIPPED' }]);
  });

  it('uses the delivery endpoint rather than an advance target for the last step', () => {
    expect(actionsFor('SHIPPED')).toEqual([{ kind: 'deliver' }]);
  });

  it('offers nothing on a terminal package', () => {
    expect(actionsFor('DELIVERED')).toEqual([]);
    expect(actionsFor('REJECTED')).toEqual([]);
    expect(isTerminal('DELIVERED')).toBe(true);
    expect(isTerminal('REJECTED')).toBe(true);
    expect(isTerminal('SHIPPED')).toBe(false);
  });

  it('labels each action in the courier’s own words', () => {
    expect(ACTION_LABEL({ kind: 'accept' })).toBe('Accept');
    expect(ACTION_LABEL({ kind: 'reject' })).toBe('Reject');
    expect(ACTION_LABEL({ kind: 'advance', to: 'PICKED_UP' })).toBe('Mark picked up');
    expect(ACTION_LABEL({ kind: 'advance', to: 'PACKAGED' })).toBe('Mark packaged');
    expect(ACTION_LABEL({ kind: 'advance', to: 'SHIPPED' })).toBe('Mark shipped');
    expect(ACTION_LABEL({ kind: 'deliver' })).toBe('Mark delivered');
  });
});

describe('pipelineStages', () => {
  it('draws the whole line, whatever stage the package is at', () => {
    expect(pipelineStages(BASE).map((stage) => stage.status)).toEqual([...PACKAGE_PIPELINE]);
  });

  it('marks what has happened, what is happening and what has not', () => {
    const shipped = {
      ...BASE,
      status: 'SHIPPED' as const,
      acceptedAt: '2026-11-18T09:05:00.000Z',
      pickedUpAt: '2026-11-18T11:20:00.000Z',
      packagedAt: '2026-11-18T12:40:00.000Z',
      shippedAt: '2026-11-18T15:00:00.000Z',
    };
    expect(pipelineStages(shipped).map((stage) => stage.state)).toEqual([
      'done',
      'done',
      'done',
      'done',
      'current',
      'ahead',
    ]);
  });

  it('leaves a rejected package where it stopped: REQUESTED done, nothing else reached', () => {
    const rejected = {
      ...BASE,
      status: 'REJECTED' as const,
      rejectedAt: '2026-11-17T08:45:00.000Z',
      rejectionReason: 'Outside our delivery area.',
    };
    expect(pipelineStages(rejected).map((stage) => stage.state)).toEqual([
      'done',
      'ahead',
      'ahead',
      'ahead',
      'ahead',
      'ahead',
    ]);
  });

  it('reads each stage’s own timestamp, and nothing else', () => {
    expect(stampFor(BASE, 'REQUESTED')).toBe(BASE.requestedAt);
    expect(stampFor(BASE, 'SHIPPED')).toBeNull();
    expect(stampFor({ ...BASE, rejectedAt: '2026-11-17T08:45:00.000Z' }, 'REJECTED')).toBe(
      '2026-11-17T08:45:00.000Z',
    );
  });
});

describe('historyEvents', () => {
  it('turns the backend’s append-only trail into timeline lines, oldest first', () => {
    const events = historyEvents([
      {
        id: 'e1',
        fromStatus: null,
        toStatus: 'REQUESTED',
        actorUserId: null,
        note: null,
        createdAt: '2026-11-19T07:40:00.000Z',
      },
      {
        id: 'e2',
        fromStatus: 'REQUESTED',
        toStatus: 'REJECTED',
        actorUserId: '0190b0a0-0000-7000-8000-0000000000d1',
        note: 'Outside our delivery area.',
        createdAt: '2026-11-19T08:10:00.000Z',
      },
    ]);
    expect(events).toHaveLength(2);
    expect(events[0]?.title).toBe('Requested');
    expect(events[1]?.title).toBe('Rejected');
    expect(events[1]?.detail).toContain('Outside our delivery area.');
  });
});

describe('the forms’ own rules', () => {
  it('requires a rejection reason of at least three characters, trimmed', () => {
    expect(rejectionReasonError('')).toBeTypeOf('string');
    expect(rejectionReasonError('  a ')).toBeTypeOf('string');
    expect(rejectionReasonError('Outside our area')).toBeNull();
    expect(rejectionReasonError('x'.repeat(501))).toBeTypeOf('string');
  });

  it('requires a tracking number before a package can be marked shipped', () => {
    expect(trackingNumberError('')).toBeTypeOf('string');
    expect(trackingNumberError('  ')).toBeTypeOf('string');
    expect(trackingNumberError('SWD-4471028')).toBeNull();
    expect(trackingNumberError('x'.repeat(81))).toBeTypeOf('string');
  });
});

describe('packageProblemNotice', () => {
  it('says what the package actually is now when the move was out of order', () => {
    const notice = packageProblemNotice(
      problem('INVALID_TRANSITION', 409, { from: 'ACCEPTED', to: 'SHIPPED', next: 'PICKED_UP' }),
    );
    expect(notice.title).toBe('This package has already moved on');
    expect(notice.body).toContain('Accepted');
    expect(notice.body).toContain('Picked up');
  });

  it('reads the out-of-order facts off the problem', () => {
    expect(
      transitionFacts(
        problem('INVALID_TRANSITION', 409, { from: 'SHIPPED', to: 'PACKAGED', next: 'DELIVERED' }),
      ),
    ).toEqual({ from: 'SHIPPED', to: 'PACKAGED', next: 'DELIVERED' });
    expect(transitionFacts(problem('NOT_FOUND', 404))).toBeNull();
    expect(transitionFacts(new Error('offline'))).toBeNull();
  });

  it('says the end of the line when there is no next stage', () => {
    const notice = packageProblemNotice(
      problem('INVALID_TRANSITION', 409, { from: 'DELIVERED', to: 'SHIPPED', next: null }),
    );
    expect(notice.body).toContain('Delivered');
    expect(notice.body).toMatch(/nothing else/i);
  });

  it('renders the server’s own words for a field it refused', () => {
    const refusal = problem('VALIDATION_FAILED', 422, {
      errors: [{ path: 'trackingNumber', message: 'Enter the tracking number' }],
    });
    expect(fieldMessage(refusal, 'trackingNumber')).toBe('Enter the tracking number');
    expect(fieldMessage(refusal, 'reason')).toBeUndefined();
    expect(fieldMessage(new Error('offline'), 'trackingNumber')).toBeUndefined();
  });

  it('explains a disabled company rather than reporting a 403', () => {
    const notice = packageProblemNotice(problem('COMPANY_DISABLED', 403));
    expect(notice.tone).toBe('warning');
    expect(notice.body).toMatch(/support/i);
  });

  it('treats a 404 as a package this company cannot see', () => {
    expect(packageProblemNotice(problem('NOT_FOUND', 404)).title).toMatch(/not here/i);
  });

  it('falls back to a plain retry for anything it does not know', () => {
    expect(packageProblemNotice(new Error('the network went away')).tone).toBe('risk');
  });
});
