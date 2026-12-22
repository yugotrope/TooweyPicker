/** One-color version of public/brand/mark-on-dark.svg, drawn in the text color. */
export const MARK = (
  <svg viewBox="0 0 32 32" className="size-[18px] flex-none" fill="currentColor" aria-hidden="true">
    <path d="M2 7l14-3v8H2z" />
    <path d="M16 4l14 3v5H16z" fillOpacity=".62" />
    <path d="M13 12h3v13H8z" />
    <path d="M16 12h3l5 13h-8z" fillOpacity=".62" />
    <path d="M8 25h16l-8 4z" fillOpacity=".36" />
  </svg>
);

export const WORDMARK = (
  <span className="whitespace-nowrap text-base leading-none font-extrabold tracking-[-0.02em]">
    Toowey<span className="font-[450]">Picker</span>
  </span>
);
