interface SwitchProps {
  label: string;
  checked: boolean;
  onClick: () => void;
}

export function Switch({ label, checked, onClick }: SwitchProps) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={onClick}
    />
  );
}
