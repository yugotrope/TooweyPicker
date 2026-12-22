import { describe, expect, it } from 'vitest';
// What Tailwind generates for the class names in src/, plus the hand-written rules.
import built from '../app.css?inline';
import appCss from '../app.css?raw';
import sliders from '../features/picker/ColorSliders.tsx?raw';

const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/tests/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const FORBIDDEN_DECLARATIONS = [
  /(?<![\w-])(-webkit-)?backdrop-filter\s*:/i,
  /(?<![\w-])will-change\s*:/i,
  /drop-shadow\s*\(/i,
  /translateZ\s*\(/i,
  /translate3d\s*\(/i,
  /rotate[XY]\s*\(|rotate3d\s*\(|matrix3d\s*\(/i,
  /(?<![\w-])perspective\s*:/i,
  /preserve-3d/i,
];
const FORBIDDEN_CLASSES =
  /(?<![\w-])(backdrop-[\w[]|drop-shadow|will-change-|perspective-|transform-(3d|gpu)|-?translate-z-|translate-3d|-?rotate-[xyz]-|scale-(z-|3d)|animate-|blur-)/;

function rules(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`(?<=^|[\\s},])${escaped}\\s*\\{[^}]*\\}`, 'g')) ?? [];
}

describe('styles compositing and motion budget', () => {
  it('generates the stylesheet this test inspects', () => {
    expect(built).toContain('.bg-panel');
    expect(built).toContain('.slider-track');
  });

  it('avoids expensive GPU compositing properties on overlay chrome', () => {
    for (const pattern of FORBIDDEN_DECLARATIONS) {
      expect(built).not.toMatch(pattern);
      expect(appCss).not.toMatch(pattern);
    }
  });

  it('uses no class name that would add a layer', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    for (const [file, text] of Object.entries(sources)) {
      expect(text.match(FORBIDDEN_CLASSES)?.[0], file).toBeUndefined();
    }
  });

  it('recognizes the utilities it is meant to stop', () => {
    for (const name of [
      'backdrop-blur-sm', 'drop-shadow-lg', 'will-change-transform', 'transform-gpu', 'transform-3d',
      'translate-z-4', '-translate-z-4', 'rotate-x-12', 'perspective-near', 'animate-spin', 'blur-sm',
      'hover:backdrop-blur-md', 'backdrop-[blur(4px)]',
    ]) {
      expect(`class="p-2 ${name}"`, name).toMatch(FORBIDDEN_CLASSES);
    }
    for (const name of ['-translate-x-1/2', 'csp-dot', 'touch-none', 'translate-y-2']) {
      expect(`class="p-2 ${name}"`, name).not.toMatch(FORBIDDEN_CLASSES);
    }
  });

  it('blurs only the viewport canvas, which the user turns on', () => {
    const blurred = built.match(/[^{}]*\{[^{}]*(?<![\w-])filter\s*:[^{}]*\}/g) ?? [];
    expect(blurred).toHaveLength(1);
    expect(blurred[0]).toContain('.viewport-canvas.blurred');
  });

  it('uses stepped timing for any infinite animation', () => {
    const infinite = built.match(/animation\s*:[^;}]*\binfinite\b[^;}]*/gi) ?? [];
    expect(infinite.length).toBeGreaterThan(0);
    for (const decl of infinite) {
      expect(decl).toMatch(/steps\s*\(/i);
    }
  });

  it('includes data-window-inactive pause rule and prefers-reduced-motion media query', () => {
    expect(built).toMatch(/html\[data-window-inactive\][\s\S]*animation-play-state\s*:\s*paused/i);
    expect(built).toMatch(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i);
  });

  it('prevents slider gradient bleed onto the left edge', () => {
    const [trackRule] = rules(built, '.slider-track');
    expect(trackRule).toMatch(/background-repeat\s*:\s*no-repeat/i);
    expect(sliders).toContain('track.current!.style.backgroundImage = channelGradient(');
    expect(sliders).not.toMatch(/style\.background\s*=|background:/);
  });

  it('keeps every interface gray free of chroma, in both themes', () => {
    const tokens = ['ground', 'panel', 'raised', 'line', 'edge', 'ink-2', 'ink'];
    for (const token of tokens) {
      const values = [...appCss.matchAll(new RegExp(`^\\s*--${token}:\\s*(.+);`, 'gm'))];
      expect(values, token).toHaveLength(2);
      for (const [, value] of values) expect(value).toMatch(/^oklch\([\d.]+ 0 0\)$/);
    }
  });
});
