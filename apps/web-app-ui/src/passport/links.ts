import { readAppConfig } from '@komtru/app-kit';
import { appSpec, readPassportUrl, webAppEnv } from '../app-config';

/**
 * Where a passport page lives. The base is the configured passport URL: a host of its own in production
 * (`https://passport.komtru.com`, so `/<slug>`), a path on this app locally (`http://localhost:3001/passport`).
 * Built from it rather than typed, so a link is right on whichever host the reader is on. A deployment that
 * has not configured it falls back to this app's own `/passport` routes, which exist for exactly that.
 */
export function passportHref(slug: string, sub?: 'listings' | 'report', query?: string): string {
  let base = '/passport';
  try {
    base = readPassportUrl(webAppEnv());
  } catch {
    // Unset in this environment: this app's own routes.
  }
  const path = `${base}/${encodeURIComponent(slug)}${sub === undefined ? '' : `/${sub}`}`;
  return query === undefined ? path : `${path}?${query}`;
}

/**
 * Your own Trust Passport. Not a `passportHref` — that builds a link on the passport host, which serves
 * the public record by slug; this is the signed-in page that reads `GET /me/passport`, and it is where a
 * screen that says "your Trust Passport" has to send you.
 */
export const myPassportHref = '/account/trust-history';

/**
 * Start Trade with this person named already (`?with=`). It is a page of the app, not of the passport host, so
 * it is made absolute: a relative link from `passport.komtru.com` would land on the passport host's rewrite.
 */
export function startTradeHref(username: string): string {
  let origin = '';
  try {
    origin = readAppConfig(appSpec, webAppEnv()).appUrl.replace(/\/+$/, '');
  } catch {
    // Unset: relative, which is right whenever this app serves the page too.
  }
  return `${origin}/trade/new?with=${encodeURIComponent(username)}`;
}
