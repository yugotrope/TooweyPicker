import type { ColorTarget, LightId, PickerMode } from './state';

export type PickerTab = 'wheel' | 'luma' | 'sliders' | 'mixer' | 'presets';

/** Which tab is open, kept apart from the wheel or palette choice that the popup shares. */
export interface PickerView {
  tab: PickerTab;
  mode: PickerMode;
  /** The Sliders tab's own switch: H and S edits hold the current value. */
  keepValue: boolean;
}

/** The tabs that share one pane, with small sliders and a value scale next to what they show. */
export const COMPACT_TABS: readonly PickerTab[] = ['wheel', 'mixer', 'presets'];

/** Only the wheel and palette tabs change `mode`, so the others never switch the popup's view. */
export function openTab(view: PickerView, tab: PickerTab): PickerView {
  if (tab === 'wheel' || tab === 'luma') {
    return { tab, mode: tab, keepValue: tab === 'luma' };
  }
  return { ...view, tab };
}

/** A wheel or palette choice made in the popup or in Settings. It never closes another tab. */
export function applySharedMode(view: PickerView, mode: PickerMode): PickerView {
  if (view.tab === 'wheel' || view.tab === 'luma') return openTab(view, mode);
  return { ...view, mode };
}

export function isValueLocked({ tab, keepValue }: PickerView): boolean {
  return tab === 'luma' || (tab === 'sliders' && keepValue);
}

const LIGHT_IDS: readonly LightId[] = ['key', 'sky', 'back', 'rim'];

/** The light the slider strip edits, or null when it shows Gloss. */
export function lightOfTarget(target: ColorTarget): LightId | null {
  return LIGHT_IDS.find((id) => id === target) ?? null;
}

export function describeTarget(target: ColorTarget): string {
  switch (target) {
    case 'base': return 'Base';
    case 'spec': return 'Highlight';
    case 'key': return 'Key light';
    case 'sky': return 'Sky light';
    case 'back': return 'Bounce light';
    case 'rim': return 'Rim light';
    case 'direct': return 'Picked color';
    default: return 'Mixer corner';
  }
}

/** Gloss always edits the active material, so name it while nothing of that material is selected. */
export function glossLabel(target: ColorTarget, materialSlot: 0 | 1): string {
  return target === 'base' || target === 'spec' ? 'Gloss' : `Gloss of Mat ${materialSlot + 1}`;
}
