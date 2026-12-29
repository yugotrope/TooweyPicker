import { Group } from './Group';

interface SegProps<T extends string | number> {
  label: string;
  items: readonly (readonly [value: T, text: string])[];
  value: T;
  tight?: boolean;
  onPick: (value: T) => void;
}

/** One choice out of a few, side by side. */
export function Seg<T extends string | number>({ label, items, value, tight, onPick }: SegProps<T>) {
  return (
    <Group label={label} className={tight ? 'seg seg-tight' : 'seg'}>
      {items.map(([item, text]) => (
        <button
          type="button"
          className="steady"
          data-label={text}
          aria-pressed={item === value}
          onClick={() => onPick(item)}
          key={item}
        >
          {text}
        </button>
      ))}
    </Group>
  );
}
