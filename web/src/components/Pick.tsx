interface PickProps {
  label: string;
  title?: string;
  /** Left out for a plain action. */
  pressed?: boolean;
  hidden?: boolean;
  onClick: () => void;
}

/** Text choice that keeps its width when it turns bold. */
export function Pick({ label, title, pressed, hidden, onClick }: PickProps) {
  return (
    <button
      type="button"
      className="pick steady"
      data-label={label}
      title={title}
      aria-pressed={pressed}
      hidden={hidden}
      onClick={onClick}
    >
      {label}
    </button>
  );
}
