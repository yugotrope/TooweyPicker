import { type KeyboardEvent, useRef } from 'react';
import { useStore } from 'zustand';
import { clamp } from '../../color/conversions';
import { glossLabel, lightOfTarget, sssLabel } from '../../pickerTabs';
import type { AppData, StoreProps, StripProp } from '../../store/appStore';
import { selectGloss, selectIntensity, selectSpread, selectSssStrength } from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';

const ARROW_DIRECTION: Record<string, number> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

const percent = (value: number) => `${Math.round(value * 100)}%`;

interface StripSliderProps extends StoreProps {
  prop: StripProp;
  label: string;
  min: number;
  max: number;
  step: number;
  select: (state: AppData) => number | null;
  format: (value: number) => string;
}

function StripSlider({ store, prop, label, min, max, step, select, format }: StripSliderProps) {
  const { setStripValue } = store.getState();
  const input = useRef<HTMLInputElement>(null);
  const output = useRef<HTMLSpanElement>(null);
  useBindFrame(store, select, (value) => {
    input.current!.value = String(value);
    input.current!.style.setProperty('--p', `${((value - min) / (max - min)) * 100}%`);
    output.current!.textContent = format(value);
  });
  // The browser covers plain arrows; add Shift for ten steps.
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const direction = ARROW_DIRECTION[e.key];
    if (!e.shiftKey || !direction) return;
    e.preventDefault();
    const slider = e.currentTarget;
    slider.value = String(clamp(slider.valueAsNumber + direction * step * 10, min, max));
    // Read back, because the input rounds to its own steps.
    setStripValue(prop, slider.valueAsNumber);
  };
  return (
    <label className="block min-w-0 flex-1">
      <span className="flex justify-between">
        <span className="text-ink-2">{label}</span>
        <span className="tabular-nums" ref={output} />
      </span>
      <input
        type="range"
        className="block"
        min={min}
        max={max}
        step={step}
        onInput={(e) => setStripValue(prop, e.currentTarget.valueAsNumber)}
        onKeyDown={onKeyDown}
        ref={input}
      />
    </label>
  );
}

/** Material sliders, or the settings of the selected light. */
export function SliderStrip({ store }: StoreProps) {
  const lightSelected = useStore(store, (s) => lightOfTarget(s.activeTarget) !== null);
  const gloss = useStore(store, (s) => glossLabel(s.activeTarget, s.activeMaterialSlot));
  const sss = useStore(store, (s) => sssLabel(s.activeTarget, s.activeMaterialSlot));
  return (
    <div className="h-11 shrink-0 px-3 pt-1.5">
      <div className="flex gap-5" hidden={lightSelected}>
        <StripSlider
          store={store}
          prop="gloss"
          label={gloss}
          min={0}
          max={1}
          step={0.01}
          select={selectGloss}
          format={percent}
        />
        <StripSlider
          store={store}
          prop="sssStrength"
          label={sss}
          min={0}
          max={1}
          step={0.01}
          select={selectSssStrength}
          format={percent}
        />
      </div>
      <div className="flex gap-5" hidden={!lightSelected}>
        <StripSlider
          store={store}
          prop="intensity"
          label="Intensity"
          min={0}
          max={2}
          step={0.02}
          select={selectIntensity}
          format={(value) => value.toFixed(2)}
        />
        <StripSlider
          store={store}
          prop="spread"
          label="Spread"
          min={0.05}
          max={1}
          step={0.01}
          select={selectSpread}
          format={percent}
        />
      </div>
    </div>
  );
}
