// Line icons on ui-kit's 24px grid and stroke. They inherit the item's colour through `currentColor`.
const Icon = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <svg
    aria-hidden
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-full w-full"
  >
    {children}
  </svg>
);

export const HUB_ICON = (
  <Icon>
    <path d="M3 10.5 12 4l9 6.5V20H3z" />
    <path d="M9 20v-6h6v6" />
  </Icon>
);

export const SIGN_OUT_ICON = (
  <Icon>
    <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />
  </Icon>
);
