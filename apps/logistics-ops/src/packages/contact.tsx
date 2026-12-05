'use client';

// The one control that asks for somebody's phone number (owner decision, 2026-12-05).
//
// Three things about it are deliberate.
//
//  1. **It is a button, not a field.** The number is never part of the package the screen already
//     holds, so it is not in the list, not in a cached detail, and not in a screenshot of either.
//     Asking for it is an act, and the backend writes an audit row saying who asked.
//  2. **It appears only at the step it belongs to**, which `contactStepFor` derives from the shared
//     `PACKAGE_CONTACT_STAGE` rather than from a list kept here. At any other stage the backend
//     answers 409, so a button anywhere else would exist only to be refused.
//  3. **It is forgotten when the person leaves.** The hook does not cache, so coming back to the
//     package asks again — a courier who needs the number twice has asked for it twice, which is
//     what the Trust Trail should be able to say.
import { Button } from '@komtru/ui-kit';
import type { PackageContactStep } from '@komtru/shared-types';
import { useRevealContact } from './hooks';
import { CONTACT_LABEL, packageProblemNotice, type Notice } from './pipeline';

export interface ContactRevealProps {
  id: string;
  step: PackageContactStep;
  onNotice: (notice: Notice | null) => void;
}

export function ContactReveal({ id, step, onNotice }: ContactRevealProps): React.JSX.Element {
  const reveal = useRevealContact(id);
  const who = CONTACT_LABEL[step];
  const shown = reveal.data;

  if (shown !== undefined) {
    return (
      <div className="mt-[14px] border-t border-solid border-border-hairline pt-[12px]">
        <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate">
          {step === 'PICKUP' ? 'Call before you collect' : 'Call before you deliver'}
        </p>
        <p className="m-0 mt-[4px] text-[13.5px] text-midnight-text">
          {shown.firstName ?? 'No name given'}
          {shown.phone === null ? (
            <span className="text-slate"> · no number on this trade</span>
          ) : (
            <>
              {' · '}
              <a className="font-mono text-trust-indigo" href={`tel:${shown.phone}`}>
                {shown.phone}
              </a>
            </>
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-[14px] border-t border-solid border-border-hairline pt-[12px]">
      <Button
        type="button"
        variant="ghost"
        disabled={reveal.isPending}
        onClick={() => {
          onNotice(null);
          reveal.mutate(step, { onError: (error) => onNotice(packageProblemNotice(error)) });
        }}
      >
        {reveal.isPending ? 'Working…' : `Show ${who}’s number`}
      </Button>
      <p className="m-0 mt-[6px] text-[11.5px] leading-[1.5] text-slate">
        Komtru records that you asked. The number is shown for this step only.
      </p>
    </div>
  );
}
