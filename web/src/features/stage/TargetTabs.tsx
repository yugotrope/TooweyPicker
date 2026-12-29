import { type MouseEvent, useRef } from 'react';
import { useStore } from 'zustand';
import { rgbToCss } from '../../color/conversions';
import { type ColorTarget, getTargetColor } from '../../state';
import type { AppData, StoreProps } from '../../store/appStore';
import { useBindFrame } from '../../store/useBindFrame';

const tab = (target: ColorTarget, label: string, title: string) => ({
  target,
  label,
  title,
  selectColor: (s: AppData) => ({ color: getTargetColor(s, target) }),
});

const TABS = [
  tab('base', 'Base', 'Base color. Right-click to use the current Clip Studio Paint color'),
  tab('spec', 'Highlight', 'Highlight color and gloss'),
  tab('sss', 'SSS', 'Subsurface scatter color (wavelengths that travel furthest through the material)'),
  tab('key', 'Key', 'Key light'),
  tab('sky', 'Sky', 'Sky light'),
  tab('back', 'Bounce', 'Bounce light'),
  tab('rim', 'Rim', 'Rim light'),
];

type TargetTabProps = StoreProps & (typeof TABS)[number];

function TargetTab({ store, target, label, title, selectColor }: TargetTabProps) {
  const { selectTarget, setBaseToCurrent } = store.getState();
  const selected = useStore(store, (s) => s.activeTarget === target);
  const dot = useRef<HTMLSpanElement>(null);
  useBindFrame(store, selectColor, ({ color }) => {
    dot.current!.style.backgroundColor = rgbToCss(color);
  });
  const takeCurrentColor = (e: MouseEvent) => {
    e.preventDefault();
    setBaseToCurrent();
  };
  return (
    <button
      type="button"
      title={title}
      className="flex h-full flex-1 flex-col items-center justify-center gap-1 rounded-t-ui text-xs text-ink-2 hover:text-ink aria-pressed:bg-panel aria-pressed:font-bold aria-pressed:text-ink"
      aria-pressed={selected}
      onClick={() => selectTarget(target)}
      onContextMenu={target === 'base' ? takeCurrentColor : undefined}
    >
      <span className="size-6 rounded-full ring-1 ring-edge" ref={dot} />
      {label}
    </button>
  );
}

export function TargetTabs({ store }: StoreProps) {
  return (
    <nav className="flex h-14 shrink-0 px-1" aria-label="What to edit">
      {TABS.map((item) => (
        <TargetTab store={store} {...item} key={item.target} />
      ))}
    </nav>
  );
}
