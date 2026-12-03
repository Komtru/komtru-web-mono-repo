'use client';

// One hub (OP-09's row, opened): its details, its agents with the rights each holds, the lifecycle log, and
// the lifecycle actions a TrustOps manager can take. Every action needs a reason and says what it does.
// Suspending or closing a hub stops it taking parcels; the platform refuses the action if parcels are
// still held there, and the screen shows that refusal in the platform's words.
import { ProblemError, type ParkHubDetail } from '@komtru/api-client';
import { Banner, Button, Chip, EmptyState, Select, Skeleton } from '@komtru/ui-kit';
import { useState } from 'react';
import { humanise, whenLabel } from '../cases/format';
import { ErrorLine, Panel, SMALL, TextArea, present } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import { ACTION_LABELS, HUB_STATUS_LABELS, OPERATING_LABELS, hubStatusTone, placeLabel } from './format';
import { parkCalls, useParkAction, useParkHub } from './hooks';
import { BackLink, PARK_HUBS_HREF, ParkFrame } from './shared';

type Kind = 'suspend' | 'reinstate' | 'close' | 'reopen' | 'reverify' | 'changePrimary';

const COPY: Record<Kind, { label: string; note: string }> = {
  suspend: {
    label: 'Suspend',
    note: 'Stops the hub taking new parcels and tells its agents. Parcels it already holds stay its responsibility.',
  },
  reinstate: { label: 'Reinstate', note: 'Lifts the suspension. The hub takes parcels again.' },
  close: { label: 'Close', note: 'Closes the hub permanently for now. It can be reopened later.' },
  reopen: { label: 'Reopen', note: 'Reopens a closed hub as an active hub.' },
  reverify: {
    label: 'Request re-verification',
    note: 'Asks for the hub to be checked again and moves its next review date to six months from now.',
  },
  changePrimary: {
    label: 'Change primary agent',
    note: 'Hands the primary role to another active agent of this hub. The previous primary agent stays on as an ordinary agent.',
  },
};

function actionsFor(hub: ParkHubDetail): Kind[] {
  if (hub.status === 'ACTIVE') return ['suspend', 'close', 'reverify', 'changePrimary'];
  if (hub.status === 'SUSPENDED') return ['reinstate', 'close'];
  return hub.operatingState === 'CLOSED' ? ['reopen'] : [];
}

function Actions({ hub }: { hub: ParkHubDetail }): React.JSX.Element {
  const kinds = actionsFor(hub);
  const [kind, setKind] = useState<Kind | null>(null);
  const [reason, setReason] = useState('');
  const [agent, setAgent] = useState('');
  const run = useParkAction((client, vars: { kind: Kind; reason: string; agent: string }) => {
    const base = { id: hub.id, reason: vars.reason };
    switch (vars.kind) {
      case 'suspend':
        return parkCalls.suspend(client, base);
      case 'reinstate':
        return parkCalls.reinstate(client, base);
      case 'close':
        return parkCalls.close(client, base);
      case 'reopen':
        return parkCalls.reopen(client, base);
      case 'reverify':
        return parkCalls.reverify(client, base);
      case 'changePrimary':
        return parkCalls.changePrimary(client, { ...base, newPrimaryUserId: vars.agent });
    }
  });
  if (kinds.length === 0) {
    return (
      <Panel heading="Actions">
        <p className="text-[12.5px] text-slate">There is nothing to do on this hub right now.</p>
      </Panel>
    );
  }
  const candidates = hub.agents.filter((a) => a.status === 'ACTIVE' && a.userId !== hub.primaryAgent?.userId);
  const complete = kind !== null && present(reason) && (kind !== 'changePrimary' || agent !== '');
  return (
    <Panel heading="Actions">
      <div role="group" aria-label="Hub actions" className="mb-[10px] flex flex-wrap gap-[8px]">
        {kinds.map((value) => (
          <Button
            key={value}
            type="button"
            variant={kind === value ? 'primary' : 'secondary'}
            onClick={() => setKind(value)}
            className={SMALL}
          >
            {COPY[value].label}
          </Button>
        ))}
      </div>
      {kind !== null && (
        <>
          <p className="mb-[8px] text-[12.5px] text-slate">{COPY[kind].note}</p>
          {kind === 'changePrimary' && (
            <Select
              label="New primary agent"
              value={agent}
              onChange={(event) => setAgent(event.target.value)}
              options={[
                { value: '', label: candidates.length === 0 ? 'No other active agent' : 'Choose an agent' },
                ...candidates.map((a) => ({ value: a.userId, label: `${a.publicId} · ${a.roleLabel}` })),
              ]}
            />
          )}
          <TextArea label="Reason" value={reason} onChange={setReason} />
          <Button
            type="button"
            disabled={!complete || run.isPending}
            onClick={() => run.mutate({ kind, reason: reason.trim(), agent })}
            className="mt-[10px]"
          >
            {COPY[kind].label}
          </Button>
          {run.isSuccess && (
            <Banner tone="info" className="mt-[10px]">
              Done. The hub log below has the entry.
            </Banner>
          )}
          <ErrorLine error={run.error} what="change this hub" />
        </>
      )}
    </Panel>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="grid grid-cols-[170px_1fr] gap-[10px] border-t border-solid border-border-hairline py-[8px] text-[12.5px] first:border-t-0">
      <dt className="font-semibold text-slate">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Detail({ hub, canManage }: { hub: ParkHubDetail; canManage: boolean }): React.JSX.Element {
  return (
    <div className="grid gap-[14px]">
      <Panel heading="Hub">
        <div className="mb-[8px] flex flex-wrap gap-[8px]">
          <Chip tone={hubStatusTone(hub.status)}>{HUB_STATUS_LABELS[hub.status]}</Chip>
          <Chip tone={hub.operatingState === 'OPEN' ? 'resolved' : 'awaiting'} dot={false}>
            {OPERATING_LABELS[hub.operatingState]}
          </Chip>
        </div>
        <dl>
          <Row label="Code">
            <span className="font-mono">{hub.code}</span>
          </Row>
          <Row label="Motor park">{hub.operatorName}</Row>
          <Row label="Terminal">{hub.branch}</Row>
          <Row label="Address">{hub.addressLine}</Row>
          <Row label="City">{placeLabel(hub.cityName, hub.stateName)}</Row>
          <Row label="Landmark">{hub.landmark ?? '—'}</Row>
          <Row label="Operating hours">{hub.operatingHours ?? '—'}</Row>
          <Row label="Verified">{hub.verifiedAt === null ? '—' : whenLabel(hub.verifiedAt)}</Row>
          <Row label="Re-verify by">{hub.reviewDueAt === null ? '—' : whenLabel(hub.reviewDueAt)}</Row>
        </dl>
      </Panel>
      <Panel heading="Agents">
        {hub.agents.length === 0 ? (
          <p className="text-[12.5px] text-slate">No agent is attached to this hub.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {hub.agents.map((agent) => (
              <li
                key={agent.id}
                className="border-t border-solid border-border-hairline py-[8px] text-[12.5px] first:border-t-0"
              >
                <b className="font-mono">{agent.publicId}</b>
                {agent.username !== null ? ` · @${agent.username}` : ''}
                <span className="text-slate">
                  {' '}
                  · {agent.roleLabel} · {agent.status === 'INVITED' ? 'Not signed in yet' : 'Active'} ·{' '}
                  {humanise(agent.verificationLevelName)}
                </span>
                <p className="my-[4px] text-[12px]">
                  Can:{' '}
                  {[
                    agent.canReceive && 'receive parcels',
                    agent.canInspect && 'inspect',
                    agent.canRelease && 'release',
                    agent.canAddStaff && 'add staff',
                  ]
                    .filter((part): part is string => typeof part === 'string')
                    .join(', ') || 'nothing yet'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {canManage ? (
        <Actions hub={hub} />
      ) : (
        <Banner tone="info">Your role can read Park hubs but not change them.</Banner>
      )}
      <Panel heading="Hub log">
        {hub.history.length === 0 ? (
          <p className="text-[12.5px] text-slate">Nothing has happened to this hub yet.</p>
        ) : (
          <ol className="m-0 list-none p-0">
            {hub.history.map((entry, index) => (
              <li
                key={`${entry.createdAt}-${entry.action}-${index}`}
                className="border-t border-solid border-border-hairline py-[8px] text-[12.5px] first:border-t-0"
              >
                <b>{ACTION_LABELS[entry.action] ?? entry.action}</b>
                <span className="text-slate"> · {whenLabel(entry.createdAt)}</span>
                <p className="my-[4px]">{entry.reason}</p>
                {entry.detail !== null && <p className="text-[12px] text-slate">{entry.detail}</p>}
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}

export function ParkHub({ hubId }: { hubId: string }): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const canView = permissions.has('park.view');
  const query = useParkHub(hubId, canView);
  const hub = query.data;
  let body: React.ReactNode;
  if (!canView) {
    body = (
      <EmptyState
        title="Park hubs are not part of your role"
        body="Your role does not include this view. If you need it, ask your team lead to review your access."
      />
    );
  } else if (query.isPending) {
    body = (
      <div role="status" aria-label="Loading the hub" className="grid gap-[8px]">
        <Skeleton width="full" />
        <Skeleton width="w80" />
      </div>
    );
  } else if (hub === undefined) {
    const missing = query.error instanceof ProblemError && query.error.status === 404;
    body = (
      <EmptyState
        tone="error"
        title={missing ? 'There is no such hub' : 'We could not load this hub'}
        body={missing ? 'The link may be wrong.' : 'The hub did not load. Try again.'}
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
    body = <Detail hub={hub} canManage={permissions.has('park.manage')} />;
  }
  return (
    <ParkFrame
      current="hubs"
      title={hub === undefined ? 'Hub' : hub.name}
      description="Where the hub stands, who runs it and what has been done to it."
    >
      <BackLink href={PARK_HUBS_HREF} label="All hubs" />
      {body}
    </ParkFrame>
  );
}
