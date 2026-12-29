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
  sssLabel,
} from '../pickerTabs';

const WHEEL: PickerView = { tab: 'wheel', mode: 'wheel' };
const LUMA: PickerView = { tab: 'luma', mode: 'luma' };

describe('picker tabs and Value Lock', () => {
  it('never changes the mode shared with the popup when Mixer or Presets opens', () => {
    for (const from of [WHEEL, LUMA]) {
      for (const tab of ['mixer', 'presets'] as PickerTab[]) {
        expect(openTab(from, tab)).toEqual({ ...from, tab });
      }
    }
    expect(openTab(WHEEL, 'luma').mode).toBe('luma');
    expect(openTab(LUMA, 'wheel').mode).toBe('wheel');
  });

  it('locks the value only on the palette', () => {
    expect(isValueLocked(WHEEL)).toBe(false);
    expect(isValueLocked(LUMA)).toBe(true);
    expect(isValueLocked(openTab(LUMA, 'mixer'))).toBe(false);
  });

  it('follows a mode change from another window without closing the open tab', () => {
    expect(applySharedMode(WHEEL, 'luma')).toEqual(LUMA);
    const mixer = openTab(WHEEL, 'mixer');
    expect(applySharedMode(mixer, 'luma')).toEqual({ ...mixer, mode: 'luma' });
    expect(isValueLocked(applySharedMode(mixer, 'luma'))).toBe(false);
  });
});

describe('slider strip', () => {
  it('shows a light only while one is selected, and names the material otherwise', () => {
    expect(lightOfTarget('rim')).toBe('rim');
    expect(lightOfTarget('base')).toBeNull();
    expect(lightOfTarget('sss')).toBeNull();
    expect(lightOfTarget('direct')).toBeNull();
    expect(glossLabel('spec', 1)).toBe('Gloss');
    expect(glossLabel('sss', 1)).toBe('Gloss');
    expect(glossLabel('direct', 1)).toBe('Gloss of Mat 2');
    expect(sssLabel('base', 0)).toBe('SSS');
    expect(sssLabel('spec', 1)).toBe('SSS');
    expect(sssLabel('sss', 1)).toBe('SSS');
    expect(sssLabel('direct', 0)).toBe('SSS of Mat 1');
    expect(sssLabel('direct', 1)).toBe('SSS of Mat 2');
    expect(sssLabel('cornerTL', 1)).toBe('SSS of Mat 2');
    expect(describeTarget('sss')).toBe('SSS tint');
    expect(describeTarget('cornerTL')).toBe('Mixer corner');
  });
});
