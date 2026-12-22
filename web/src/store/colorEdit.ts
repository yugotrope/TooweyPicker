import { resolveSaturation } from '../color/colorMemory';
import { type RGB, rgbToOklab } from '../color/conversions';
import { resolveStableHue } from '../color/wheelMath';
import type { CspBridgeClient, PickerPrefsPayload } from '../cspBridge';
import type { FrameScheduler } from './frame';

export interface EditedColor {
  currentColor: RGB;
  hueCache: number;
  saturationCache: number;
  lockedOklabL: number;
}

export interface ColorEdit {
  commit: boolean;
  /** Defaults to the color's own hue, or the remembered one for grays. */
  hue?: number | null;
  /** HSV saturation. Defaults to the color's own, or the remembered one for black. */
  saturation?: number | null;
  /** Value stays where the user locked it, whatever 8-bit rounding makes of the color. */
  keepLockedL?: boolean;
}

/** Always assigns a new color object: widgets hold finer values than RGB and must repaint. */
export function setCurrentColor(
  state: EditedColor,
  rgb: RGB,
  { hue, saturation, keepLockedL }: Omit<ColorEdit, 'commit'> = {}
): void {
  state.saturationCache =
    saturation ?? resolveSaturation(rgb, state.currentColor, state.saturationCache);
  state.currentColor = { ...rgb };
  state.hueCache = hue ?? resolveStableHue(rgb, state.hueCache);
  if (!keepLockedL) state.lockedOklabL = rgbToOklab(rgb).L;
}

export interface PublishDeps {
  bridge: Pick<CspBridgeClient, 'pushColor' | 'broadcastPickerColor'>;
  frame: Pick<FrameScheduler, 'flush'>;
}

/** Tells CSP and the other window about an edit made in this one, and paints a commit at once. */
export function publishEdit(
  { bridge, frame }: PublishDeps,
  source: PickerPrefsPayload['source'],
  rgb: RGB,
  state: Pick<EditedColor, 'hueCache' | 'saturationCache'> & { liveSync: boolean },
  commit: boolean
): void {
  const { hueCache, saturationCache } = state;
  if (state.liveSync || commit) bridge.pushColor(rgb, hueCache, saturationCache);
  bridge.broadcastPickerColor(source, rgb, hueCache, saturationCache);
  if (commit) frame.flush();
}
