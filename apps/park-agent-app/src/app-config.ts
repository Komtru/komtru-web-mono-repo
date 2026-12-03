// What this app states about itself, for `@komtru/app-kit`. Committed, not configured: the scope is
// a property of the product, not of the environment.
//
// LOGISTICS, the same scope logistics.komtru.com requires: a Park Agent is a member of the Park company
// and signs in through the logistics route (design §7.3), which is why there is no fourth scope. There
// is no `elsewhereUrlEnv` for the reason logistics-ops gives: both apps hold the same scope, so
// middleware never sees a mismatch. Telling an agent from a courier operator takes the backend's answer
// about the company (`GET /logistics/me`), and a member of any other company is sent to the logistics
// portal (`src/auth/destination.ts`).
import type { AppSpec } from '@komtru/app-kit';

export const appSpec = {
  appName: 'park-agent-app',
  scope: 'LOGISTICS',
  signInPath: '/sign-in',
  homePath: '/',
} as const satisfies AppSpec;
