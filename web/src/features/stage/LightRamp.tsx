import { type KeyboardEvent, useRef } from 'react';
import { useStore } from 'zustand';
import { rgbToCss, rgbToHex } from '../../color/conversions';
import { type LightRampSwatch, computeLightRamp } from '../../color/lightRamp';
import { Group } from '../../components/Group';
import { getActiveMaterial } from '../../state';
import type { StoreProps } from '../../store/appStore';
import { selectLightRamp } from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';

const SWATCH_COUNT = 5;
const SWATCH_INDICES = [0, 1, 2, 3, 4] as const;

export function LightRamp({ store }: StoreProps) {
  const { pickRampSwatch } = store.getState();
  const activeRampIndex = useStore(store, (s) => s.activeRampIndex);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const swatches = useRef<LightRampSwatch[]>([]);

  useBindFrame(store, selectLightRamp, (slice) => {
    const computed = computeLightRamp(
      getActiveMaterial(slice),
      slice.lights,
      slice.viewMode,
      slice.posterizeSteps
    );
    swatches.current = computed;
    for (let i = 0; i < computed.length; i++) {
      const btn = buttons.current[i];
      if (!btn) continue;
      const { label, rgb } = computed[i];
      const hex = rgbToHex(rgb);
      btn.style.backgroundColor = rgbToCss(rgb);
      btn.title = `${label} — ${hex}`;
      btn.setAttribute('aria-label', `${label} ${hex}`);
    }
  });

  const handleClick = (index: number) => {
    const swatch = swatches.current[index];
    if (swatch) pickRampSwatch(index, swatch.rgb);
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      buttons.current[(index + 1) % SWATCH_COUNT]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      buttons.current[(index + SWATCH_COUNT - 1) % SWATCH_COUNT]?.focus();
    }
  };

  return (
    <Group label="Light ramp" className="flex h-7 shrink-0 items-center gap-1 px-3 pb-1.5">
      {SWATCH_INDICES.map((index) => (
        <button
          key={index}
          ref={(el) => {
            buttons.current[index] = el;
          }}
          type="button"
          className="flex-1 h-5 rounded-[4px] ring-1 ring-edge/60 hover:z-10 hover:ring-ink focus-visible:z-10 aria-pressed:z-10 aria-pressed:ring-2 aria-pressed:ring-ink aria-pressed:ring-offset-1 aria-pressed:ring-offset-ground"
          aria-pressed={activeRampIndex === index}
          onClick={() => handleClick(index)}
          onKeyDown={(e) => handleKeyDown(index, e)}
        />
      ))}
    </Group>
  );
}
