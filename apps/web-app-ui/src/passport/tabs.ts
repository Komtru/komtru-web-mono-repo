export type PassportTab = 'listings' | 'reviews' | 'about';

/** The tab a `?tab=` names; anything else is the first. Plain code, so the server page can call it. */
export const tabOf = (raw: string | string[] | undefined): PassportTab =>
  raw === 'reviews' || raw === 'about' ? raw : 'listings';
