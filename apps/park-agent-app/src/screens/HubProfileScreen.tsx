'use client';

import { Chip, SectionLabel, SettingsGroup, SettingsRow } from '@komtru/ui-kit';
import { HUB_STATUS, ROLE_TITLE, actionsLine } from '../hubs/profile';
import { useHub } from '../hubs/HubProvider';

/**
 * PA9. The hub as an entity, and the person operating it. Two deviations from the reference, both C23: the
 * "Payout account" row is dropped, because no money is paid through Komtru to a hub and nothing in this app
 * holds an account number; and the agent's name and the hub operator's are not drawn, because `/park/agent/me`
 * does not carry them and the screen does not invent them. "+ Add staff" shows only to an agent whose assignment
 * has `canAddStaff`, with the reference's own caveat.
 */
export function HubProfileScreen(): React.JSX.Element {
  const { assignment } = useHub();
  const { hub } = assignment;
  const status = HUB_STATUS[hub.status];
  return (
    <>
      <div className="mb-[14px] flex items-start justify-between gap-[10px]">
        <div className="min-w-0 text-[11.5px] leading-[1.5] text-slate">
          {hub.addressLine}
          {hub.landmark !== null && <>, {hub.landmark}</>}
          <div>{hub.branch} branch</div>
        </div>
        <Chip tone={status.tone}>{status.label}</Chip>
      </div>

      <div className="mb-[14px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px]">
        <b className="block text-[13px]">{ROLE_TITLE[assignment.roleLabel]}</b>
        <span className="text-[11px] text-slate">{actionsLine(assignment)}</span>
      </div>

      <SettingsGroup label="Hub controls">
        <SettingsRow label="Operating hours" sub={hub.operatingHours ?? 'Not set yet'} href="/shift" />
        <SettingsRow
          label="Authorization"
          sub={hub.status === 'ACTIVE' ? 'Approved by TrustOps' : status.label}
          control={<Chip tone={status.tone}>{hub.status === 'ACTIVE' ? 'Valid' : status.label}</Chip>}
        />
      </SettingsGroup>

      <SectionLabel>Staff access</SectionLabel>
      <div className="mb-[14px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px]">
        <ul className="m-0 flex list-none flex-col gap-[10px] p-0">
          <li>
            <b className="block text-[12.5px]">You</b>
            <span className="text-[10.5px] text-slate">
              {assignment.roleLabel === 'PRIMARY_AGENT' ? 'Primary' : 'Staff'} · {actionsLine(assignment)}
            </span>
          </li>
          {assignment.canAddStaff && (
            <li>
              <b className="block text-[12.5px]">+ Add staff</b>
              <span className="text-[10.5px] text-slate">
                Requires TrustOps approval before release rights
              </span>
            </li>
          )}
        </ul>
      </div>

      <SettingsGroup label="Hub tools">
        <SettingsRow label="Handover log" sub="What the hub has handed over" href="/handovers" />
        <SettingsRow label="Scan a parcel" sub="Check a waybill against what the hub expects" href="/scan" />
        <SettingsRow label="Shift & hours" sub="When the hub is open" href="/shift" />
        <SettingsRow label="Handover statement" sub="Handovers by period" href="/statement" />
        <SettingsRow label="Count the hub" sub="Check what is held against what is expected" href="/count" />
      </SettingsGroup>
    </>
  );
}
