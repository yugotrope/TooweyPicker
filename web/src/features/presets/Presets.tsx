import { type RefObject, useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import type { Viewport3D } from '../../canvas/viewport3d';
import { Seg } from '../../components/Seg';
import type { PresetPart, StoreProps } from '../../store/appStore';
import { selectPreset } from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';

const PARTS: [value: PresetPart, text: string][] = [
  ['both', 'Both'],
  ['material', 'Mat'],
  ['light', 'Light'],
];

function PresetControls({ store }: StoreProps) {
  const { setPresetPart, toggleSavingPreset, cancelSavingPreset } = store.getState();
  const part = useStore(store, (s) => s.presetPart);
  const saving = useStore(store, (s) => s.savingPreset);
  useEffect(() => {
    if (!saving) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelSavingPreset();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, cancelSavingPreset]);
  return (
    <div className="flex h-7 items-center justify-between">
      <div hidden={saving}>
        <Seg label="What a preset loads" items={PARTS} value={part} tight onPick={setPresetPart} />
      </div>
      <span className="font-semibold" role="status" hidden={!saving}>
        Choose a slot
      </span>
      <button
        type="button"
        className="btn px-[7px]"
        title={saving ? 'Keep the presets as they are' : 'Save the current look to a slot'}
        onClick={toggleSavingPreset}
      >
        {saving ? 'Cancel' : 'Save'}
      </button>
    </div>
  );
}

interface PresetsProps extends StoreProps {
  /** Draws the thumbnails, so they need no WebGL context of their own. */
  viewport: RefObject<Viewport3D | null>;
}

const SLOTS = [0, 1, 2, 3, 4, 5].map((index) => ({ index, select: selectPreset(index) }));

function PresetSlot({ store, viewport, index, select }: PresetsProps & (typeof SLOTS)[number]) {
  const { choosePreset } = store.getState();
  const preset = useStore(store, (s) => s.presets[index]);
  const saving = useStore(store, (s) => s.savingPreset);
  const selected = useStore(store, (s) => s.selectedPresetIndex === index);
  const image = useRef<HTMLImageElement>(null);
  const drawn = useRef('');
  useBindFrame(store, select, (shown) => {
    const key = JSON.stringify(shown);
    if (key === drawn.current) return;
    drawn.current = key;
    image.current!.src = viewport.current!.renderPresetThumbnail(shown.material, shown.lights, 96);
  });
  const name = preset ? preset.name : 'Empty';
  const label = saving
    ? `Save here, over slot ${index + 1} (${name})`
    : `${name} (slot ${index + 1})`;
  return (
    <button
      type="button"
      className="aspect-square overflow-hidden rounded-[4px] bg-ground aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-ink"
      title={label}
      aria-label={label}
      aria-pressed={!saving && selected}
      onClick={() => choosePreset(index)}
    >
      <img className="size-full" alt="" hidden={!preset} ref={image} />
    </button>
  );
}

export function Presets({ store, viewport }: PresetsProps) {
  const hidden = useStore(store, (s) => s.view.tab !== 'presets');
  return (
    <div className="flex h-full flex-col justify-between" hidden={hidden}>
      <div className="grid grid-cols-3 gap-2">
        {SLOTS.map((slot) => (
          <PresetSlot store={store} viewport={viewport} {...slot} key={slot.index} />
        ))}
      </div>
      <PresetControls store={store} />
    </div>
  );
}
