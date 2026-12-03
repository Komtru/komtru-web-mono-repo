'use client';

// OP-08, Hub application review: the same case layout as every other case. Evidence on the left (the
// application, its documents opened one at a time, the evidence matrix, the applicant, the status log),
// the decision on the right. The advisory is read by nothing: it never picks an outcome or fills a field.
//
// Approving is gated twice: a reviewer confirms the proof of authorization (a separate, recorded act), and
// the platform refuses an approval while any check is open, naming it. Unlike the reference, the permissions
// the new hub's primary agent gets are not chosen here: the platform grants the primary agent all four and
// TrustOps adjusts them on the hub afterwards.
import {
  ProblemError,
  reassignCase,
  type CaseTrailEntry,
  type ParkApplicationDetail,
  type ParkChangeItem,
} from '@komtru/api-client';
import {
  AdvisoryBox,
  Banner,
  Button,
  CaseLayout,
  Chip,
  DecisionPanel,
  EmptyState,
  EvidenceMatrix,
  OptionCard,
  Skeleton,
  TextField,
  TrustTrail,
  type TimelineEvent,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { humanise, ownerLabel, priorityLabel, trailLabel, whenLabel } from '../cases/format';
import { useCaseAction, useCaseTrail } from '../cases/hooks';
import { dueLabel } from '../identity/format';
import { ErrorLine, Panel, SMALL, TextArea, present } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import {
  DOCUMENT_CHOICES,
  FIELD_CHOICES,
  UNRESOLVED_LABELS,
  changeLabel,
  evidenceRows,
  levelLabel,
  originLabel,
  parkLabel,
  placeLabel,
  statusLabel,
  statusTone,
} from './format';
import { parkCalls, useParkAction, useParkApplication, useParkDocument } from './hooks';
import { BackLink, PARK_APPLICATIONS_HREF, ParkFrame } from './shared';

type Detail = ParkApplicationDetail;

function Row({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="grid grid-cols-[170px_1fr] gap-[10px] border-t border-solid border-border-hairline py-[8px] text-[12.5px] first:border-t-0">
      <dt className="font-semibold text-slate">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function ApplicationPanel({ item }: { item: Detail }): React.JSX.Element {
  const { form } = item;
  const dash = (value: string | null): string => (value === null || value === '' ? '—' : value);
  return (
    <Panel heading="Application">
      <dl>
        <Row label="Motor park">{dash(form.operatorName)}</Row>
        <Row label="Terminal name">{dash(form.branchName)}</Row>
        <Row label="Address">{dash(form.addressLine)}</Row>
        <Row label="City">{placeLabel(item.cityName, item.stateName)}</Row>
        <Row label="Landmark">{dash(form.landmark)}</Row>
        <Row label="Operating hours">{dash(form.operatingHours)}</Row>
        <Row label="Contact phone">
          <span className="font-mono">{dash(form.contactPhone)}</span>
        </Row>
        <Row label="Applicant name">{dash(form.applicantFullName)}</Row>
        <Row label="Applied">{originLabel(item.origin)}</Row>
        <Row label="Submitted">
          {item.submittedAt === null ? '—' : whenLabel(item.submittedAt)}
          {item.submissionCount > 1 ? ` · submission ${item.submissionCount}` : ''}
        </Row>
      </dl>
      {item.changesRequested.length > 0 && (
        <Banner tone="info" className="mt-[12px]">
          Waiting on the applicant to change: {item.changesRequested.map((e) => changeLabel(e)).join(', ')}.
        </Banner>
      )}
    </Panel>
  );
}

const isImage = (type: string | null): boolean => type !== null && type.startsWith('image/');

/** One document, signed only when a reviewer presses View, drawn inline and never as a link. */
function DocumentView({
  applicationId,
  document,
}: {
  applicationId: string;
  document: Detail['documents'][number];
}): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const view = useParkDocument(applicationId, document.docType, document.slot, shown);
  return (
    <figure className="m-0">
      <figcaption className="mb-[6px] flex flex-wrap items-center justify-between gap-[8px] text-[12.5px]">
        <b>{document.label}</b>
        {document.viewable ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setShown(!shown)}
            aria-label={`${shown ? 'Hide' : 'View'} ${document.label}`}
            className={SMALL}
          >
            {shown ? 'Hide' : 'View'}
          </Button>
        ) : (
          <span className="text-[11.5px] text-slate">Closed to reviewers</span>
        )}
      </figcaption>
      {shown && view.isPending && (
        <p role="status" className="text-[12px] text-slate">
          Opening the document…
        </p>
      )}
      {shown && view.isError && (
        <p className="rounded-md border border-dashed border-border-hairline p-[14px] text-[12px] text-slate">
          This file is not available. It may have been removed, or your role may not include it.
        </p>
      )}
      {shown &&
        view.data !== undefined &&
        (isImage(view.data.contentType) ? (
          // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL, never optimised or cached
          <img
            src={view.data.url}
            alt={document.label}
            className="max-h-[420px] w-full rounded-md border border-solid border-border-hairline object-contain"
          />
        ) : (
          <iframe
            title={document.label}
            src={view.data.url}
            className="h-[420px] w-full rounded-md border border-solid border-border-hairline"
          />
        ))}
    </figure>
  );
}

function Documents({ item }: { item: Detail }): React.JSX.Element {
  return (
    <Panel heading="Documents">
      {item.documents.length === 0 ? (
        <p className="text-[12px] text-slate">The applicant has not attached any documents.</p>
      ) : (
        <div className="grid gap-[14px]">
          {item.documents.map((document) => (
            <DocumentView
              key={`${document.docType}-${document.slot}`}
              applicationId={item.applicationId}
              document={document}
            />
          ))}
        </div>
      )}
      <p className="mt-[10px] text-[11.5px] text-slate">
        A document is opened when you press View, and that view is recorded against you. You can open them
        only while the application awaits a decision.
      </p>
    </Panel>
  );
}

function ApplicantPanel({ item }: { item: Detail }): React.JSX.Element {
  const { applicant } = item;
  return (
    <Panel heading="Applicant">
      <dl>
        <Row label="Account">
          <span className="font-mono">{applicant.publicId}</span>
          {applicant.username !== null ? ` · @${applicant.username}` : ''}
        </Row>
        <Row label="Verification">
          {levelLabel(applicant.verificationLevelName, applicant.verificationLevel)}
        </Row>
        <Row label="Trade history">
          {applicant.trades.total === 0
            ? 'No trades yet'
            : `${applicant.trades.total} ${applicant.trades.total === 1 ? 'trade' : 'trades'}, ${applicant.trades.completed} completed`}
        </Row>
        <Row label="Member since">{whenLabel(applicant.memberSince)}</Row>
      </dl>
    </Panel>
  );
}

function History({ item }: { item: Detail }): React.JSX.Element {
  return (
    <Panel heading="Status log">
      <ol className="m-0 list-none p-0">
        {item.history.map((entry, index) => (
          <li
            key={`${entry.createdAt}-${entry.toStatus}-${index}`}
            className="border-t border-solid border-border-hairline py-[8px] text-[12.5px] first:border-t-0"
          >
            <b>
              {entry.fromStatus === null ? '' : `${humanise(entry.fromStatus)} → `}
              {humanise(entry.toStatus)}
            </b>
            <span className="text-slate">
              {' '}
              ·{' '}
              {entry.actorType === 'STAFF'
                ? 'Staff'
                : entry.actorType === 'APPLICANT'
                  ? 'Applicant'
                  : 'System'}{' '}
              · {whenLabel(entry.createdAt)}
            </span>
            {entry.reason !== null && <p className="my-[4px]">{entry.reason}</p>}
            {entry.requested.length > 0 && (
              <p className="my-[4px] text-[12px]">
                Asked for: {entry.requested.map((r) => changeLabel(r)).join(', ')}
              </p>
            )}
            {entry.policyCitation !== null && (
              <p className="font-mono text-[11px] text-trust-gray">Applied per {entry.policyCitation}</p>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

const trailEvents = (entries: CaseTrailEntry[], viewerId: string | undefined): TimelineEvent[] =>
  entries.map((entry) => ({
    id: String(entry.id),
    title: trailLabel(entry.type),
    detail: [
      entry.reason,
      entry.actorUserId === null ? 'System' : ownerLabel(entry.actorUserId, viewerId),
      whenLabel(entry.occurredAt),
    ]
      .filter((part): part is string => part !== null && part !== '')
      .join(' · '),
  }));

function Trail({ caseId, viewerId }: { caseId: string; viewerId: string | undefined }): React.JSX.Element {
  const trail = useCaseTrail(caseId);
  if (trail.failed) {
    return (
      <Panel heading="Trust Trail">
        <p className="text-[12px] text-slate">The Trust Trail did not load. Reload the page to try again.</p>
      </Panel>
    );
  }
  return (
    <>
      <TrustTrail
        events={trailEvents(trail.entries, viewerId)}
        empty={trail.loading ? 'Loading the Trust Trail…' : undefined}
      />
      {trail.hasMore && (
        <Button
          type="button"
          variant="secondary"
          disabled={trail.loadingMore}
          onClick={trail.loadMore}
          className={`${SMALL} mt-[10px]`}
        >
          {trail.loadingMore ? 'Loading…' : 'Load older'}
        </Button>
      )}
    </>
  );
}

const advisoryLines = (item: Detail): string[] => [item.advisory.suggestion, ...item.advisory.rationale];

function Advisory({ item }: { item: Detail }): React.JSX.Element {
  return <AdvisoryBox label={item.advisory.label}>{advisoryLines(item)}</AdvisoryBox>;
}

function Ownership({
  item,
  canManage,
  viewerId,
}: {
  item: Detail;
  canManage: boolean;
  viewerId: string | undefined;
}): React.JSX.Element {
  const [reason, setReason] = useState('');
  const take = useParkAction(parkCalls.assign);
  const reassign = useCaseAction((client, vars: { toUserId: string; reason: string }) =>
    client.call(reassignCase, { params: { id: item.caseId }, body: vars }),
  );
  if (item.ownerUserId === null) {
    return (
      <Panel heading="Your decision">
        <p className="mb-[10px] text-[12.5px] text-slate">
          Nobody owns this application yet. Take it to decide it.
        </p>
        <Button
          type="button"
          disabled={take.isPending}
          onClick={() => take.mutate(item.applicationId)}
          className={SMALL}
        >
          Take this application
        </Button>
        <ErrorLine error={take.error} what="take this application" />
      </Panel>
    );
  }
  return (
    <Panel heading="Your decision">
      <p className="mb-[10px] text-[12.5px] text-slate">
        {ownerLabel(item.ownerUserId, viewerId)} owns this application. Only its owner can decide it.
        {canManage ? ' Reassign it to yourself, with a reason, to take it over.' : ''}
      </p>
      {canManage && (
        <>
          <TextField
            label="Reason for reassigning"
            value={reason}
            maxLength={1000}
            onChange={(event) => setReason(event.target.value)}
          />
          <Button
            type="button"
            disabled={!present(reason) || viewerId === undefined || reassign.isPending}
            onClick={() => {
              if (viewerId !== undefined) reassign.mutate({ toUserId: viewerId, reason: reason.trim() });
            }}
            className={`${SMALL} mt-[10px]`}
          >
            Reassign to me
          </Button>
          <ErrorLine error={reassign.error} what="reassign this application" />
        </>
      )}
    </Panel>
  );
}

type Outcome = 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT';

const OUTCOME_COPY: Record<Outcome, { label: string; note: string }> = {
  APPROVE: {
    label: 'Approve',
    note: 'Creates the hub and activates it with this applicant as its primary agent, in one step. The applicant is told. The hub starts open and is due its first re-verification in six months.',
  },
  REQUEST_CHANGES: {
    label: 'Request changes',
    note: 'Sends it back to the applicant with the documents and fields you name. They resubmit, and it returns here as a new submission.',
  },
  REJECT: {
    label: 'Reject',
    note: 'Ends this application. The applicant is told your reason, and may apply again.',
  },
};

function ChangePicker({
  picked,
  onToggle,
}: {
  picked: ReadonlySet<string>;
  onToggle: (kind: ParkChangeItem['kind'], key: string) => void;
}): React.JSX.Element {
  const group = (
    heading: string,
    kind: ParkChangeItem['kind'],
    choices: readonly { key: string; label: string }[],
  ) => (
    <fieldset className="m-0 mb-[10px] min-w-0 border-0 p-0">
      <legend className="mb-[4px] text-[12px] font-semibold">{heading}</legend>
      <div className="grid gap-[4px]">
        {choices.map((choice) => (
          <label key={choice.key} className="flex items-center gap-[8px] text-[12.5px]">
            <input
              type="checkbox"
              checked={picked.has(`${kind}:${choice.key}`)}
              onChange={() => onToggle(kind, choice.key)}
            />
            {choice.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <div role="group" aria-label="What the applicant should change">
      {group('Documents', 'DOCUMENT', DOCUMENT_CHOICES)}
      {group('Form fields', 'FIELD', FIELD_CHOICES)}
    </div>
  );
}

/** The reviewer's own check that the proof of authorization is genuine. An approval is refused without it. */
function Authority({ item }: { item: Detail }): React.JSX.Element {
  const [reason, setReason] = useState('');
  const confirm = useParkAction(parkCalls.confirmAuthority);
  const { authority } = item.evidence;
  if (authority.confirmed) {
    return (
      <Banner tone="info" className="mb-[10px]">
        You or a colleague confirmed the proof of authorization
        {authority.confirmedAt === null ? '' : ` on ${whenLabel(authority.confirmedAt)}`}.
      </Banner>
    );
  }
  return (
    <div className="mb-[12px] rounded-md border border-dashed border-border-hairline p-[12px]">
      <p className="mb-[8px] text-[12.5px]">
        Open the proof of authorization and confirm it is genuine and from the park. Approval is refused until
        you do.
      </p>
      <TextField
        label="What you checked"
        value={reason}
        maxLength={1000}
        onChange={(event) => setReason(event.target.value)}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={!present(reason) || !authority.evidenceSubmitted || confirm.isPending}
        onClick={() => confirm.mutate({ id: item.applicationId, reason: reason.trim() })}
        className={`${SMALL} mt-[8px]`}
      >
        Confirm proof of authorization
      </Button>
      <ErrorLine error={confirm.error} what="confirm the authorization" />
    </div>
  );
}

function DecisionForm({ item }: { item: Detail }): React.JSX.Element {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [reason, setReason] = useState('');
  const [policy, setPolicy] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const approve = useParkAction(parkCalls.approve);
  const reject = useParkAction(parkCalls.reject);
  const changes = useParkAction(parkCalls.requestChanges);
  const pending = approve.isPending || reject.isPending || changes.isPending;

  const toggle = (kind: ParkChangeItem['kind'], key: string): void => {
    const id = `${kind}:${key}`;
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  const requested: ParkChangeItem[] = [...picked].map((id) => {
    const [kind, key] = id.split(':') as [ParkChangeItem['kind'], string];
    return { kind, key };
  });

  const blocked = outcome === 'APPROVE' && item.unresolved.length > 0;
  const complete =
    outcome !== null &&
    present(reason) &&
    present(policy) &&
    !blocked &&
    (outcome !== 'REQUEST_CHANGES' || requested.length > 0);

  const record = (): void => {
    const body = { id: item.applicationId, reason: reason.trim(), policyCitation: policy.trim() };
    if (outcome === 'APPROVE') approve.mutate(body);
    else if (outcome === 'REJECT') reject.mutate(body);
    else if (outcome === 'REQUEST_CHANGES') changes.mutate({ ...body, requested });
  };

  return (
    <DecisionPanel
      heading="Your decision"
      advisory={advisoryLines(item)}
      advisoryLabel={item.advisory.label}
      policy={{ policy: 'Park hub onboarding', section: '7.8', note: 'design, the Park network' }}
      footnote="Your reason and the policy you cite are saved to the Trust Trail and the admin action log."
      actions={
        <>
          <Authority item={item} />
          {(Object.keys(OUTCOME_COPY) as Outcome[]).map((value) => (
            <OptionCard
              key={value}
              name={`outcome-${item.applicationId}`}
              value={value}
              checked={outcome === value}
              onChange={() => setOutcome(value)}
            >
              {OUTCOME_COPY[value].label}
            </OptionCard>
          ))}
          {outcome !== null && <p className="text-[12px] text-slate">{OUTCOME_COPY[outcome].note}</p>}
          {blocked && (
            <Banner tone="risk">
              Cannot approve yet: {item.unresolved.map((check) => UNRESOLVED_LABELS[check]).join('; ')}.
            </Banner>
          )}
          {outcome === 'REQUEST_CHANGES' && <ChangePicker picked={picked} onToggle={toggle} />}
          <TextArea label="Reason" value={reason} onChange={setReason} />
          <TextField
            label="Policy cited"
            value={policy}
            maxLength={200}
            placeholder="For example: Design §7.8, authorization must come from the park"
            onChange={(event) => setPolicy(event.target.value)}
          />
          <Button type="button" disabled={!complete || pending} onClick={record}>
            Record decision
          </Button>
          <ErrorLine error={approve.error ?? reject.error ?? changes.error} what="record the decision" />
        </>
      }
    />
  );
}

function Decided({ item }: { item: Detail }): React.JSX.Element {
  const last = [...item.history]
    .reverse()
    .find((entry) => entry.actorType === 'STAFF' && entry.reason !== null);
  return (
    <Panel heading="Decision recorded">
      <b className="block text-[14px]">{statusLabel(item.status)}</b>
      {last === undefined ? (
        <p className="mt-[4px] text-[12px] text-slate">
          This application is {statusLabel(item.status).toLowerCase()}.
        </p>
      ) : (
        <div className="mt-[6px] text-[12.5px]">
          <p className="my-[4px]">{last.reason}</p>
          {last.requested.length > 0 && (
            <p className="my-[4px]">Asked for: {last.requested.map((e) => changeLabel(e)).join(', ')}</p>
          )}
          <p className="font-mono text-[11px] text-trust-gray">
            Applied per {last.policyCitation} · {whenLabel(last.createdAt)}
          </p>
        </div>
      )}
    </Panel>
  );
}

function Decision({
  item,
  viewerId,
  can,
}: {
  item: Detail;
  viewerId: string | undefined;
  can: { manage: boolean; cases: boolean };
}): React.JSX.Element {
  if (item.status === 'APPROVED' || item.status === 'REJECTED' || item.status === 'CHANGES_REQUESTED') {
    return (
      <>
        <Decided item={item} />
        {item.status === 'CHANGES_REQUESTED' && (
          <Banner tone="info">It returns here, as a new submission, when the applicant resubmits.</Banner>
        )}
      </>
    );
  }
  if (!can.manage) {
    return (
      <>
        <Advisory item={item} />
        <Banner tone="info">Your role can read Park applications but not decide them.</Banner>
      </>
    );
  }
  if (!(item.ownerUserId !== null && item.ownerUserId === viewerId)) {
    return (
      <>
        <Advisory item={item} />
        <Ownership item={item} canManage={can.cases} viewerId={viewerId} />
      </>
    );
  }
  return <DecisionForm item={item} />;
}

export function ParkReview({ applicationId }: { applicationId: string }): React.JSX.Element {
  const viewer = useStaffViewer();
  const viewerId = viewer.me?.user.id;
  const { permissions } = viewer;
  const canView = permissions.has('park.view');
  const query = useParkApplication(applicationId, canView);
  const item = query.data;

  let body: React.ReactNode;
  if (!canView) {
    body = (
      <EmptyState
        title="This application is not part of your role"
        body="Your role does not include Park applications. If you need them, ask your team lead to review your access."
      />
    );
  } else if (query.isPending) {
    body = (
      <div role="status" aria-label="Loading the park application" className="grid gap-[8px]">
        <Skeleton width="full" />
        <Skeleton width="w80" />
      </div>
    );
  } else if (item === undefined) {
    const missing = query.error instanceof ProblemError && query.error.status === 404;
    body = (
      <EmptyState
        tone="error"
        title={missing ? 'There is no such application' : 'We could not load this application'}
        body={
          missing
            ? 'It may not have been submitted yet, or the link is wrong.'
            : 'The application did not load. Your role may not include Park review.'
        }
        action={
          missing ? undefined : (
            <Button type="button" onClick={() => void query.refetch()} className={SMALL}>
              Try again
            </Button>
          )
        }
      />
    );
  } else {
    const finished = item.caseState === 'DECIDED' || item.caseState === 'CLOSED';
    const due = dueLabel(item.slaDueAt);
    body = (
      <CaseLayout
        caseId={item.caseNumber}
        subject={`${parkLabel(item.operatorName, item.branchName)} — hub application`}
        parties={`${placeLabel(item.cityName, item.stateName)} · ${item.applicant.publicId} · ${ownerLabel(item.ownerUserId, viewerId)}`}
        status={
          <>
            <Chip tone={statusTone(item.status)} dot>
              {statusLabel(item.status)}
            </Chip>
            {!finished && item.status !== 'CHANGES_REQUESTED' && (
              <Chip tone={due.overdue ? 'risk' : 'verified'} dot={false}>
                {due.label}
              </Chip>
            )}
            <Chip
              tone={item.priority === 'URGENT' || item.priority === 'HIGH' ? 'risk' : 'verified'}
              dot={false}
            >
              {priorityLabel(item.priority as Parameters<typeof priorityLabel>[0]) ?? humanise(item.priority)}
            </Chip>
          </>
        }
        evidence={
          <>
            <ApplicationPanel item={item} />
            <Documents item={item} />
            <EvidenceMatrix rows={evidenceRows(item.evidence)} heading="Evidence matrix" />
            <ApplicantPanel item={item} />
            <History item={item} />
            {permissions.has('cases.view') && <Trail caseId={item.caseId} viewerId={viewerId} />}
          </>
        }
        decision={
          <Decision
            item={item}
            viewerId={viewerId}
            can={{ manage: permissions.has('park.manage'), cases: permissions.has('cases.manage') }}
          />
        }
      />
    );
  }

  return (
    <ParkFrame
      current="custody"
      title="Hub application"
      description="Approving turns an applicant into a live hub. It is decided by a person, on the evidence."
    >
      <BackLink href={PARK_APPLICATIONS_HREF} label="Park network applications" />
      {body}
    </ParkFrame>
  );
}
