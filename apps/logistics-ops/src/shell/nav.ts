// The portal's sections. Packages first: it is what a courier opens the portal to do, and Team is
// something an admin does now and then.
export const SECTIONS = [
  { id: 'packages', label: 'Packages', href: '/packages' },
  { id: 'team', label: 'Team', href: '/team' },
] as const;
export type SectionId = (typeof SECTIONS)[number]['id'];
