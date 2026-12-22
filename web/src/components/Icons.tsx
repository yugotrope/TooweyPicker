import type { ReactNode } from 'react';

const shape = (path: string) => (
  <svg
    viewBox="0 0 24 24"
    className="size-4"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
);

export const SHAPE_ICONS = {
  focusedPalette: shape('M4 5l12 2 4 12-12-2z'),
  fullPalette: shape('M4 4h16v16H4zM12 4v16M4 12h16'),
  triangle: shape('M6 4l14 8-14 8z'),
  square: shape('M5 5h14v14H5z'),
};

// Lucide icons (ISC), see public/licenses/Lucide-ISC.txt.
const lucide = (paths: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    className="size-4"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {paths}
  </svg>
);

export const SETTINGS_ICON = lucide(
  <>
    <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
    <circle cx="12" cy="12" r="3" />
  </>
);
export const MINIMIZE_ICON = lucide(<path d="M5 12h14" />);
export const CLOSE_ICON = lucide(
  <>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </>
);
