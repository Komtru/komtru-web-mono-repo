'use client';

// The portal's package board, kept current without being asked (T-162). Modelled on
// `useTradeLive` in `@komtru/api-client/react`, and for the same three reasons:
//
//   * A push is a signal to refetch, never data. `packageUpdateSchema` is deliberately thin — no
//     tracking number, no rejection reason, no trade code — and what this company may see is
//     decided by the HTTP read, which re-authorises on every request.
//   * Rooms are lost on every disconnect and a push the server could not deliver is never
//     replayed, so the room is joined again on EVERY `connect`, and once the join is answered the
//     board is read again: whatever moved while the socket was down is only recoverable that way.
//   * Every push causes a read, whatever its `occurredAt`. Comparing the server's time against
//     this device's clock is how an earlier version silently stopped updating on a machine a few
//     minutes fast. A read is idempotent and TanStack Query shares one in flight.
//
// One room covers the whole portal: `company:<companyId>` (`PACKAGE_ROOM_PREFIX`), the company
// being the viewer's own, from `GET /logistics/me` — never from a URL, a query or a body. The
// gateway's authorizer takes the company from the re-resolved session and would refuse anything
// else, which is the point.
import { useSocket } from '@komtru/api-client/react';
import { PACKAGE_ROOM_PREFIX, PACKAGE_UPDATED_EVENT, packageUpdateSchema } from '@komtru/shared-types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { packageKeys } from './hooks';

/** How often the board is read while nothing is pushing it to this device. */
export const FALLBACK_POLL_MS = 30_000;

/** `{ joined: true }` and nothing else is a join. Any other answer, or none, is not. */
const isJoined = (ack: unknown): boolean =>
  typeof ack === 'object' && ack !== null && (ack as { joined?: unknown }).joined === true;

export interface PackagesLive {
  /** The gateway refused the room. The board is read on a timer instead (`FALLBACK_POLL_MS`). */
  refused: boolean;
  /** True while the board depends on a timer rather than a push — what the screen may say so. */
  polling: boolean;
}

export function usePackagesLive(companyId: string | undefined): PackagesLive {
  const { socket, connected } = useSocket();
  const queries = useQueryClient();
  const [refused, setRefused] = useState(false);

  // Whether the socket is up *right now*, read by the join effect without that effect re-running on
  // it. Written in an effect rather than during render (a ref is not render state), and declared
  // first so it is already current whenever the effect below runs again.
  const isConnected = useRef(connected);
  useEffect(() => {
    isConnected.current = connected;
  }, [connected]);

  useEffect(() => {
    if (!socket || companyId === undefined) return undefined;
    let active = true;
    const reread = (): void => {
      void queries.invalidateQueries({ queryKey: packageKeys.all });
    };

    const join = (): void => {
      void (async () => {
        let joined = false;
        try {
          joined = isJoined(
            await socket.emitWithAck('room:join', { prefix: PACKAGE_ROOM_PREFIX, id: companyId }),
          );
        } catch {
          // The emit itself failed (the socket dropped mid-ask). Not joined; the next connect rejoins.
        }
        if (!active) return;
        setRefused(!joined);
        // Whatever happened before the join, or while the socket was down, is only behind the API.
        reread();
      })();
    };

    const onUpdate = (payload: unknown): void => {
      // Parsed, then discarded: the only thing a push decides here is *that* to read, never *what*.
      if (!packageUpdateSchema.safeParse(payload).success) return;
      reread();
    };

    socket.on('connect', join);
    socket.on(PACKAGE_UPDATED_EVENT, onUpdate);
    // Already connected when this mounted: no `connect` is coming for it.
    if (isConnected.current) join();

    return () => {
      active = false;
      socket.off('connect', join);
      socket.off(PACKAGE_UPDATED_EVENT, onUpdate);
    };
  }, [socket, companyId, queries]);

  // The fallback: read on a timer while the push channel is not delivering. `connected` is false
  // with no socket URL, before the first connection and after a drop; `refused` is a room the
  // gateway said no to. A screen must never depend on a push it will not get.
  const polling = !connected || refused;
  useEffect(() => {
    if (!polling) return undefined;
    const timer = setInterval(() => {
      void queries.invalidateQueries({ queryKey: packageKeys.all });
    }, FALLBACK_POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [polling, queries]);

  return { refused, polling };
}
