import { describe, expect, it } from 'vitest';
import {
  type PickerTab,
  type PickerView,
  applySharedMode,
  describeTarget,
  glossLabel,
  isValueLocked,
  lightOfTarget,
  openTab,
} from '../pickerTabs';

const WHEEL: PickerView = { tab: 'wheel', mode: 'wheel', keepValue: false };
const LUMA: PickerView = { tab: 'luma', mode: 'luma', keepValue: true };

describe('picker tabs and Value Lock', () => {
  it('never changes the mode shared with the popup when Sliders, Mixer or Presets opens', () => {
    for (const from of [WHEEL, LUMA]) {
      for (const tab of ['sliders', 'mixer', 'presets'] as PickerTab[]) {
        expect(openTab(from, tab)).toEqual({ ...from, tab });
      }
    }
    expect(openTab(WHEEL, 'luma').mode).toBe('luma');
    expect(openTab(LUMA, 'wheel').mode).toBe('wheel');
  });

  it('locks the value on the palette, and on Sliders only while its switch is on', () => {
    expect(isValueLocked(WHEEL)).toBe(false);
    expect(isValueLocked(LUMA)).toBe(true);
    expect(isValueLocked(openTab(LUMA, 'sliders'))).toBe(true);
    expect(isValueLocked(openTab(WHEEL, 'sliders'))).toBe(false);
    expect(isValueLocked(openTab(LUMA, 'mixer'))).toBe(false);
  });

  it('keeps the Sliders switch across Mixer and Presets', () => {
    const on = { ...openTab(WHEEL, 'sliders'), keepValue: true };
    expect(isValueLocked(openTab(openTab(on, 'mixer'), 'sliders'))).toBe(true);
  });

  it('follows a mode change from another window without closing the open tab', () => {
    expect(applySharedMode(WHEEL, 'luma')).toEqual(LUMA);
    const sliders = openTab(WHEEL, 'sliders');
    expect(applySharedMode(sliders, 'luma')).toEqual({ ...sliders, mode: 'luma' });
    expect(isValueLocked(applySharedMode(sliders, 'luma'))).toBe(false);
  });
});

describe('slider strip', () => {
  it('shows a light only while one is selected, and names the material otherwise', () => {
    expect(lightOfTarget('rim')).toBe('rim');
    expect(lightOfTarget('base')).toBeNull();
    expect(lightOfTarget('direct')).toBeNull();
    expect(glossLabel('spec', 1)).toBe('Gloss');
    expect(glossLabel('direct', 1)).toBe('Gloss of Mat 2');
    expect(describeTarget('cornerTL')).toBe('Mixer corner');
  });
});
