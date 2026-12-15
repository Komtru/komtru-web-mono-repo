// Paths the console serves without a STAFF session.
//
// `/sign-in` is always open (`createKomtruMiddleware` adds it), and since 2026-12-15 it is where
// setting up normally happens: a staff sign-in the platform refuses is retried as a consumer one,
// and an admin with an invitation outstanding finishes on that page. The rest are the doors that
// were there first, and still work:
//
//   /welcome          OP-28: accept the invitation and set up two-step sign-in. Signed in as the
//                     consumer account the invitation is for, never as staff.
//   /invite           the link in the invitation email; it only forwards to /welcome.
//   /api/invitation   the route handlers that sign that consumer account in — used by /welcome and
//                     by /sign-in's own fallback.
//
// `/api/auth` is open inside the middleware itself: the handlers there are how a session is got.
export const PUBLIC_PATHS = ['/welcome', '/invite', '/api/invitation'] as const;
