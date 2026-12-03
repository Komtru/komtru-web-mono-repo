// The agent app's sections. One for now: arrival, inspection and handover join it with their own
// features, and a nav item for a screen that does not exist yet would be a stub.
export const SECTIONS = [{ id: 'hub', label: 'My hub', href: '/' }] as const;
export type SectionId = (typeof SECTIONS)[number]['id'];
