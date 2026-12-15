'use client';

import { captureException } from '@sentry/nextjs';
import { KomtruProviders, createKomtruQueryClient } from '@komtru/app-kit/react';
import { publicEnv, readAppConfig } from '@komtru/app-kit';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { appSpec } from '../app-config';
import { CACHE_MAX_AGE_MS, createOpsPersister, shouldPersistQuery } from './persistence';

/**
 * One TanStack Query client, one `ApiClient`, and the decision `@komtru/app-kit` refuses to make
 * for an app: what a session ending looks like. Here it is the sign-in screen.
 *
 * The session is `null` at first paint on purpose. The refresh cookie is scoped to `/api/auth`, so
 * a page cannot read it; the first call that needs a session refreshes through the same-origin
 * route handler before it goes out, and every query of that first batch waits on the one refresh.
 * A console that needs the person's permissions waits for it too, which is why `<ConsoleFrame>`
 * draws an empty sidebar until it lands.
 */
export function Providers({ children }: { children: React.ReactNode }): React.JSX.Element {
  const router = useRouter();
  const config = readAppConfig(appSpec, publicEnv());
  // One client, owned here rather than by `KomtruProviders`, so the persister can be wrapped round
  // it. Created once: a client rebuilt on a render is a cache thrown away on a render.
  const [queries] = useState(() => createKomtruQueryClient());
  const persister = useMemo(() => createOpsPersister(), []);

  const onSessionEnded = useCallback(() => {
    try {
      // `replace`, not `push`: a dead session is not somewhere to go back to.
      router.replace(appSpec.signInPath);
    } catch (error) {
      captureException(error);
    }
  }, [router]);

  const providers = (
    <KomtruProviders
      config={{ apiUrl: config.apiUrl, socketUrl: config.socketUrl }}
      session={null}
      onSessionEnded={onSessionEnded}
      queryClient={queries}
    >
      {children}
    </KomtruProviders>
  );

  // Without storage the console behaves exactly as it always did: it asks the platform.
  if (persister === undefined) return providers;

  return (
    <PersistQueryClientProvider
      client={queries}
      persistOptions={{
        persister,
        maxAge: CACHE_MAX_AGE_MS,
        // The default writes the WHOLE cache, which here is other people's disputes, identity
        // cases and trades. One query is allowed through; see `persistence.ts`.
        dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery },
      }}
    >
      {providers}
    </PersistQueryClientProvider>
  );
}
