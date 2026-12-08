'use client';

import { Chip, SettingsGroup, SettingsRow } from '@komtru/ui-kit';
import { OPERATING_STATE } from '../hubs/profile';
import { useHub } from '../hubs/HubProvider';
import { loadLast } from '../hubs/count';

/**
 * SP-M31. Reads the hub's state and hours as Komtru holds them. The reference draws an "open now" switch, a row
 * per day and "Add a closure"; none of those has an agent-side endpoint (TrustOps controls a hub's operating
 * state and the hours are one line of text), so nothing here pretends to change them. A listed deviation.
 */
export function ShiftScreen(): React.JSX.Element {
  const { assignment } = useHub();
  const { hub } = assignment;
  const state = OPERATING_STATE[hub.operatingState];
  const last = loadLast(hub.id);
  return (
    <>
      <SettingsGroup>
        <SettingsRow
          label="Hub is open now"
          sub={state.sub}
          control={<Chip tone={state.tone}>{state.label}</Chip>}
        />
      </SettingsGroup>
      <SettingsGroup label="Usual hours">
        <SettingsRow label="Opening hours" sub={hub.operatingHours ?? 'Not set yet'} />
      </SettingsGroup>
      <p className="mb-[14px] text-[11.5px] leading-[1.6] text-trust-gray">
        Changing the hours or closing for a public holiday is not possible from this app yet. Contact Komtru
        TrustOps and they will update it. Buyers are told what Komtru holds here.
      </p>
      <SettingsGroup>
        <SettingsRow
          label="Count the hub"
          sub={last === null ? 'Weekly · not counted on this phone yet' : `Weekly · last counted ${last.on}`}
          href="/count"
        />
      </SettingsGroup>
    </>
  );
}
