'use client';

import type { ShipOption } from '@komtru/api-client';
import { OptionCard } from '@komtru/ui-kit';

/**
 * What the seller picked, in the shape the caller needs to act on it. A company is carried by id
 * because that is what `POST /trades/:id/ship/company` takes; the name rides along only so the
 * screen can say who is coming without looking it up again.
 */
export type ShipMethod =
  { kind: 'PARK' } | { kind: 'COMPANY'; companyId: string; name: string } | { kind: 'SELF_ARRANGED' };

/** The radio's value. A company needs its id in the value; the other two are their own kind. */
const valueOf = (option: ShipOption): string =>
  option.kind === 'COMPANY' ? `COMPANY:${option.companyId}` : option.kind;

const PARK_TEXT = 'Through a Park hub — the buyer collects it with a PIN, and Komtru holds the custody trail';
const OWN_TEXT = 'Arrange it myself — you send it and keep the waybill as proof';
const COMPANY_TEXT = 'They come for the item and deliver it to the buyer';

/**
 * X2: how the seller is sending it, drawn from the list the platform computed.
 *
 * **Every option is rendered, including the unavailable ones.** The server pins Park first
 * whatever the answer precisely so a client can show it disabled with the reason
 * (`buildShipOptions`, m2 §7.8); an earlier version of this screen instead rendered the chooser
 * only when Park was available and dropped company rows entirely, so a seller in an unserved city
 * was dropped straight onto the self-arranged form and never learnt the other ways existed.
 *
 * The reason is drawn as text under the label rather than as a tooltip. This is mobile web: a
 * touch device has no hover, and the sellers most likely to meet an unserved city are on phones.
 */
export function ShipMethodChoice({
  options,
  chosen,
  onChoose,
}: {
  options: readonly ShipOption[];
  chosen: ShipMethod | undefined;
  onChoose: (method: ShipMethod) => void;
}): React.JSX.Element {
  const isChosen = (option: ShipOption): boolean => {
    if (chosen === undefined) return false;
    if (option.kind === 'COMPANY') return chosen.kind === 'COMPANY' && chosen.companyId === option.companyId;
    return chosen.kind === option.kind;
  };

  return (
    <>
      {options.map((option) => {
        const label = option.kind === 'PARK' ? PARK_TEXT : option.kind === 'COMPANY' ? option.name : OWN_TEXT;
        // Park's reason is the platform's own sentence, never one written here. A company and the
        // seller's own arrangement get a standing line; neither carries a reason today.
        const description =
          option.kind === 'PARK'
            ? (option.reason?.message ?? undefined)
            : option.kind === 'COMPANY'
              ? COMPANY_TEXT
              : undefined;

        return (
          <OptionCard
            key={valueOf(option)}
            name="ship-method"
            value={valueOf(option)}
            checked={isChosen(option)}
            disabled={!option.available}
            {...(description === undefined ? {} : { description })}
            onChange={() => {
              // A disabled radio does not fire change in a browser, but nothing here should depend
              // on that: an unavailable option is never a choice, whatever fired.
              if (!option.available) return;
              onChoose(
                option.kind === 'COMPANY'
                  ? { kind: 'COMPANY', companyId: option.companyId, name: option.name }
                  : { kind: option.kind },
              );
            }}
          >
            {label}
          </OptionCard>
        );
      })}
    </>
  );
}
