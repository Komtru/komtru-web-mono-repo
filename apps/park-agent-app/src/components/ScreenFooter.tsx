'use client';

import { StickyFooter } from '@komtru/ui-kit';
import { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

/** The shell's footer slot. A screen cannot hand its actions up as a prop, so it portals them in. */
export const FooterSlotContext = createContext<HTMLElement | null>(null);

/**
 * `.btn-sticky`: the screen's real actions, pinned to the foot of the viewport as the reference's are, whatever
 * the height of the screen. Drawn into the frame's footer slot, outside the padded body.
 */
export function ScreenFooter({ children }: { children: React.ReactNode }): React.JSX.Element | null {
  const slot = useContext(FooterSlotContext);
  return slot === null ? null : createPortal(<StickyFooter>{children}</StickyFooter>, slot);
}
