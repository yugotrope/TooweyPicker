import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { Group } from '../../components/Group';
import { Seg } from '../../components/Seg';
import { Switch } from '../../components/Switch';
import type { AppSettings } from '../../cspBridge';
import type { SettingsWindowStore, ToggleField } from '../../store/settingsWindowStore';

export interface StoreProps {
  store: SettingsWindowStore;
}

type ChoiceField = 'theme' | 'defaultPickerMode' | 'wheelShape' | 'lumaMode' | 'popupSize';

interface RowProps {
  label: string;
  help?: string;
  children: ReactNode;
}

export function Row({ label, help, children }: RowProps) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-6 py-1.5">
      <div className="min-w-0">
        <div className="text-base">{label}</div>
        {help && <div className="text-ink-2">{help}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Heading({ children }: { children: string }) {
  return <h2 className="pt-6 pb-1 text-lg font-bold">{children}</h2>;
}

interface ToggleProps extends StoreProps {
  field: ToggleField;
  label: string;
}

export function Toggle({ store, field, label }: ToggleProps) {
  const checked = useStore(store, (s) => s.settings[field]);
  return (
    <Switch label={label} checked={checked} onClick={() => store.getState().toggle(field)} />
  );
}

export function ToggleRow({ help, ...toggle }: ToggleProps & { help?: string }) {
  return (
    <Row label={toggle.label} help={help}>
      <Toggle {...toggle} />
    </Row>
  );
}

interface ChoiceProps<K extends ChoiceField> extends StoreProps {
  field: K;
  label: string;
}

export function ChoiceRow<K extends ChoiceField>({
  store,
  field,
  label,
  items,
}: ChoiceProps<K> & { items: readonly (readonly [value: AppSettings[K], text: string])[] }) {
  const value = useStore(store, (s) => s.settings[field]);
  return (
    <Row label={label}>
      <Seg
        label={label}
        items={items}
        value={value}
        onPick={(next) => store.getState().save({ [field]: next })}
      />
    </Row>
  );
}

/** Like `ChoiceRow`, with a picture of each choice. */
export function PictureChoice<K extends ChoiceField>({
  store,
  field,
  label,
  items,
}: ChoiceProps<K> & {
  items: readonly (readonly [value: AppSettings[K], text: string, src: string])[];
}) {
  const value = useStore(store, (s) => s.settings[field]);
  return (
    <div className="flex-1">
      <div className="pb-1.5 text-base">{label}</div>
      <Group label={label} className="flex gap-2">
        {items.map(([item, text, src]) => (
          <button
            type="button"
            className="choice"
            aria-pressed={item === value}
            onClick={() => store.getState().save({ [field]: item })}
            key={item}
          >
            <img className="size-18" alt="" src={src} />
            {text}
          </button>
        ))}
      </Group>
    </div>
  );
}
