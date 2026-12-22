import { sameRgb } from '../../color/colorMemory';
import { type RGB, hexToRgb } from '../../color/conversions';

/** The color to commit when hex editing ends, or null if the user did not enter a new one. */
export function resolveHexEdit(before: string, after: string, current: RGB): RGB | null {
  if (after.trim() === before) return null;
  const parsed = hexToRgb(after);
  return parsed && !sameRgb(parsed, current) ? parsed : null;
}
