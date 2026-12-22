import { rgbToCss } from '../color/conversions';
import { type LumaPaletteMode, renderLumaPalette } from '../color/oklabSlice';
import type { ValueEditor } from '../color/valueEditor';
import { palettePoint, pickOnPalette } from '../color/valueScale';
import { bindDrag } from '../components/drag';
import { mountMarkup } from './mount';

export class LumaPaletteWidget {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cursor: HTMLElement;
  private mode: LumaPaletteMode = 'focused';
  private drawn = '';
  private teardown = new AbortController();

  constructor(
    host: HTMLElement,
    private editor: ValueEditor,
    private size: number
  ) {
    const { signal } = this.teardown;
    const html = `
      <canvas class="block size-full" role="img" aria-label="Every color at the current value"></canvas>
      <span class="palette-cursor"></span>`;
    const classes = ['relative', 'cursor-crosshair', 'touch-none'];
    mountMarkup(host, { html, classes }, signal);
    this.canvas = host.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.cursor = host.querySelector('.palette-cursor')!;
    const pick = (x: number, y: number, commit: boolean) => {
      this.editor.memory = pickOnPalette(this.editor.memory, x, y, this.mode);
      this.editor.callbacks.onPick({ ...this.editor.memory.rgb }, commit);
    };
    bindDrag(host, pick, signal);
  }

  dispose(): void {
    this.teardown.abort();
  }

  setSize(size: number): void {
    this.size = size;
  }

  render(mode: LumaPaletteMode): void {
    this.mode = mode;
    const { memory } = this.editor;
    // Redrawn on every step of a value drag, so it costs no more texels than it needs: the Full
    // palette is one smooth field, while Focused has a hard gamut edge.
    const texels = mode === 'full' ? Math.ceil(this.size / 2) : this.size;
    const key = `${texels}|${mode}|${Math.round(memory.L * 500)}`;
    if (key !== this.drawn) {
      this.drawn = key;
      if (this.canvas.width !== texels) {
        this.canvas.width = texels;
        this.canvas.height = texels;
      }
      renderLumaPalette(this.ctx, texels, memory.L, mode);
    }
    const { x, y } = palettePoint(memory, mode);
    this.cursor.style.left = `${x * 100}%`;
    this.cursor.style.top = `${y * 100}%`;
    this.cursor.style.backgroundColor = rgbToCss(memory.rgb);
  }
}
