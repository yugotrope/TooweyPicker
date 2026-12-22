import { sameRgb } from './colorMemory';
import {
  type RGB,
  type YCbCr,
  clamp,
  clampOklabToSrgbAtL,
  rgbToOklab,
  rgbToYcbcr,
  ycbcrToClampedRgb,
} from './conversions';
import {
  type LumaPaletteMode,
  fullSquarePointToOklab,
  lumaPaletteToPoint,
  pointToLumaPalette,
} from './oklabSlice';

/**
 * What the value scale holds still while value moves: the OKLab chroma direction, the place on
 * the Full palette, or the luma-chroma pair that keeps color strong at the ends.
 */
export type ScaleKind = 'chroma' | 'palettePoint' | 'strongColor';

export interface ValueMemory {
  /** OKLab lightness, shown to the user as Value. */
  L: number;
  a: number;
  b: number;
  /** Position on the Full palette, -1 to 1. */
  nx: number;
  ny: number;
  ycbcr: YCbCr;
  /** The color this memory produced. Any other incoming color replaces the memory. */
  rgb: RGB;
}

const PLANE = 1001;

export function scaleKindFor(mode: LumaPaletteMode, strongColor: boolean): ScaleKind {
  if (mode === 'focused') return 'chroma';
  return strongColor ? 'strongColor' : 'palettePoint';
}

function fromRgb(rgb: RGB, L: number): ValueMemory {
  const lab = rgbToOklab(rgb);
  const point = lumaPaletteToPoint(lab, PLANE, 'full', L);
  return {
    L,
    a: lab.a,
    b: lab.b,
    nx: clamp((2 * point.x) / (PLANE - 1) - 1, -1, 1),
    ny: clamp(1 - (2 * point.y) / (PLANE - 1), -1, 1),
    ycbcr: rgbToYcbcr(rgb),
    rgb: { ...rgb },
  };
}

/** Keeps the unquantized coordinates while `rgb` is still the color they produced. */
export function resolveValueMemory(memory: ValueMemory | null, rgb: RGB, L: number): ValueMemory {
  if (memory && sameRgb(memory.rgb, rgb)) return memory.L === L ? memory : { ...memory, L };
  return fromRgb(rgb, L);
}

/** The gamut math stops just short of black and white, where only one color is left anyway. */
function atValue(L: number, compute: () => RGB): RGB {
  if (L <= 0) return { r: 0, g: 0, b: 0 };
  if (L >= 1) return { r: 255, g: 255, b: 255 };
  return compute();
}

export function scalePosition(memory: ValueMemory, kind: ScaleKind): number {
  return clamp(kind === 'strongColor' ? memory.ycbcr.y : memory.L, 0, 1);
}

export function editValueScale(memory: ValueMemory, kind: ScaleKind, t: number): ValueMemory {
  if (kind === 'strongColor') {
    const ycbcr = { ...memory.ycbcr, y: clamp(t, 0, 1) };
    const rgb = ycbcrToClampedRgb(ycbcr);
    return { ...fromRgb(rgb, clamp(rgbToOklab(rgb).L, 0, 1)), ycbcr };
  }
  const L = clamp(t, 0, 1);
  if (kind === 'chroma') {
    const { a, b } = memory;
    return { ...fromRgb(atValue(L, () => clampOklabToSrgbAtL(L, a, b).rgb), L), a, b };
  }
  const { nx, ny } = memory;
  return { ...fromRgb(atValue(L, () => fullSquarePointToOklab(nx, ny, L).rgb), L), nx, ny };
}

/** `x` and `y` run from 0 to 1 across the palette square. Value does not change. */
export function pickOnPalette(
  memory: ValueMemory,
  x: number,
  y: number,
  mode: LumaPaletteMode
): ValueMemory {
  const { lab, rgb } = pointToLumaPalette(x * (PLANE - 1), y * (PLANE - 1), PLANE, memory.L, mode);
  const next = { ...fromRgb(rgb, memory.L), a: lab.a, b: lab.b };
  if (mode === 'focused') return next;
  return { ...next, nx: clamp(2 * x - 1, -1, 1), ny: clamp(1 - 2 * y, -1, 1) };
}

/** Where the current color sits on the palette, 0 to 1 on both axes. */
export function palettePoint(memory: ValueMemory, mode: LumaPaletteMode): { x: number; y: number } {
  if (mode === 'full') return { x: (memory.nx + 1) / 2, y: (1 - memory.ny) / 2 };
  const point = lumaPaletteToPoint(rgbToOklab(memory.rgb), PLANE, mode, memory.L);
  return { x: point.x / (PLANE - 1), y: point.y / (PLANE - 1) };
}

export function scaleRamp(memory: ValueMemory, kind: ScaleKind): RGB[] {
  const steps = 24;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    if (kind === 'strongColor') return ycbcrToClampedRgb({ ...memory.ycbcr, y: t });
    return atValue(t, () =>
      kind === 'chroma'
        ? clampOklabToSrgbAtL(t, memory.a, memory.b).rgb
        : fullSquarePointToOklab(memory.nx, memory.ny, t).rgb
    );
  });
}

/** Changes only when the ramp would look different, so a drag along the scale reuses it. */
export function rampKey(memory: ValueMemory, kind: ScaleKind): string {
  const [u, v] =
    kind === 'strongColor'
      ? [memory.ycbcr.cb, memory.ycbcr.cr]
      : kind === 'chroma'
        ? [memory.a, memory.b]
        : [memory.nx, memory.ny];
  return `${kind}|${u.toFixed(4)}|${v.toFixed(4)}`;
}
