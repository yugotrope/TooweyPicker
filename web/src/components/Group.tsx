import type { ReactNode } from 'react';

interface GroupProps {
  label: string;
  className: string;
  children: ReactNode;
}

/** Controls that belong together, named for screen readers. */
export function Group({ label, className, children }: GroupProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a <fieldset> brings a border and a minimum width.
    <div className={className} role="group" aria-label={label}>
      {children}
    </div>
  );
}
