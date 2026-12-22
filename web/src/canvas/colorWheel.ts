import { type RGB, clamp, hsvToRgb, rgbToCss } from '../color/conversions';
import { type WheelMemory, resolveSvMemory } from '../color/colorMemory';
import {
  getSvSquareRect,
  hueToRingAngleRad,
  resolveStableHue,
  ringAngleRadToHue,
  squarePointToSv,
  svToSquarePoint,
} from '../color/wheelMath';
import type { WheelShape } from '../state';
import { mountMarkup } from './mount';

interface ColorWheelCallbacks {
  onColorChange: (
    rgb: RGB,
    edit: { hue: number; saturation: number; commit: boolean }
  ) => void;
}

export class ColorWheelWidget {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private size: number;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);

  private currentRgb: RGB = { r: 128, g: 82, b: 205 };
  private hue = 262;
  private sat = 60;
  private val = 80;
  private wheelShape: WheelShape = 'triangle';
  private dragMode: 'none' | 'ring' | 'triangle' | 'square' = 'none';
  private hueRingCanvas: HTMLCanvasElement;
  private teardown = new AbortController();

  constructor(
    container: HTMLElement,
    private callbacks: ColorWheelCallbacks,
    size: number,
    private memory: WheelMemory = { sv: null }
  ) {
    this.size = size;
    const html =
      '<canvas class="block cursor-crosshair touch-none" role="img" aria-label="Color wheel"></canvas>';
    mountMarkup(container, { html }, this.teardown.signal);
    this.canvas = container.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.hueRingCanvas = document.createElement('canvas');
    this.resizeCanvases();
    this.bindPointer();
    this.render();
  }

  dispose(): void {
    this.teardown.abort();
  }

  setSize(nextSize: number): void {
    if (nextSize === this.size) return;
    this.size = nextSize;
    this.resizeCanvases();
    this.render();
  }

  private resizeCanvases(): void {
    const pixels = Math.round(this.size * this.dpr);
    for (const canvas of [this.canvas, this.hueRingCanvas]) {
      canvas.width = pixels;
      canvas.height = pixels;
    }
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;
    this.renderHueRingCache();
  }

  private renderHueRingCache(): void {
    const rCtx = this.hueRingCanvas.getContext('2d')!;
    rCtx.save();
    rCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    rCtx.clearRect(0, 0, this.size, this.size);
    const { cx, cy, outerR, innerR } = this.getGeometry();
    const ringMid = (outerR + innerR) * 0.5;
    const ringWidth = outerR - innerR;
    for (let deg = 0; deg < 360; deg += 2) {
      const a0 = hueToRingAngleRad(deg - 1);
      const a1 = hueToRingAngleRad(deg + 2);
      rCtx.beginPath();
      rCtx.arc(cx, cy, ringMid, a0, a1);
      rCtx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
      rCtx.lineWidth = ringWidth;
      rCtx.stroke();
    }
    rCtx.restore();
  }

  update(rgb: RGB, hueCache: number, saturation: number, wheelShape: WheelShape): void {
    this.currentRgb = { ...rgb };
    if (this.dragMode !== 'square' && this.dragMode !== 'triangle') {
      this.hue = resolveStableHue(rgb, hueCache);
      const sv = resolveSvMemory(this.memory.sv, rgb, saturation);
      this.memory.sv = sv;
      this.sat = sv.s;
      this.val = sv.v;
    }
    this.wheelShape = wheelShape;
    this.render();
  }

  private getGeometry() {
    const cx = this.size * 0.5;
    const cy = this.size * 0.5;
    const outerR = this.size * 0.465;
    const ringThick = Math.max(13, Math.round(this.size * 0.097));
    const innerR = outerR - ringThick;
    const triR = innerR - 3;
    return { cx, cy, outerR, innerR, triR };
  }

  private getTriangleVertices() {
    const { cx, cy, triR } = this.getGeometry();
    const aHue = 0;
    const aWhite = (-2 * Math.PI) / 3;
    const aBlack = (2 * Math.PI) / 3;
    return {
      hue: { x: cx + Math.cos(aHue) * triR, y: cy + Math.sin(aHue) * triR },
      white: { x: cx + Math.cos(aWhite) * triR, y: cy + Math.sin(aWhite) * triR },
      black: { x: cx + Math.cos(aBlack) * triR, y: cy + Math.sin(aBlack) * triR },
    };
  }

  private bindPointer(): void {
    const { signal } = this.teardown;
    const getLocal = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.size,
        y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.size,
      };
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const { x, y } = getLocal(e);

      const { cx, cy, outerR, innerR } = this.getGeometry();
      const dist = Math.hypot(x - cx, y - cy);

      if (dist >= innerR - 2 && dist <= outerR + 4) {
        this.dragMode = 'ring';
        this.canvas.setPointerCapture(e.pointerId);
        this.handleDrag(x, y, false);
      } else if (dist < innerR) {
        this.dragMode = this.wheelShape === 'square' ? 'square' : 'triangle';
        this.canvas.setPointerCapture(e.pointerId);
        this.handleDrag(x, y, false);
      }
    };

    const onMove = (e: PointerEvent) => {
      if (this.dragMode === 'none') return;
      const { x, y } = getLocal(e);
      this.handleDrag(x, y, false);
    };

    const endDrag = (e: PointerEvent) => {
      if (this.dragMode === 'none') return;
      const { x, y } = getLocal(e);
      this.handleDrag(x, y, true);
      this.dragMode = 'none';
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
    };

    this.canvas.addEventListener('pointerdown', onDown, { signal });
    this.canvas.addEventListener('pointermove', onMove, { signal });
    this.canvas.addEventListener('pointerup', endDrag, { signal });
    this.canvas.addEventListener('pointercancel', endDrag, { signal });
  }

  private handleDrag(x: number, y: number, commit: boolean): void {
    const { cx, cy, innerR } = this.getGeometry();

    if (this.dragMode === 'ring') {
      const angle = Math.atan2(y - cy, x - cx);
      this.hue = ringAngleRadToHue(angle);
      this.emitWheelColor(commit);
      return;
    }

    if (this.dragMode === 'square') {
      const rect = getSvSquareRect(cx, cy, innerR);
      const { s, v } = squarePointToSv(x, y, rect);
      this.sat = s;
      this.val = v;
      this.emitWheelColor(commit);
      return;
    }

    if (this.dragMode === 'triangle') {
      const { hue: vh, white: vw, black: vb } = this.getTriangleVertices();
      const denom = (vw.y - vb.y) * (vh.x - vb.x) + (vb.x - vw.x) * (vh.y - vb.y);
      let wH = ((vw.y - vb.y) * (x - vb.x) + (vb.x - vw.x) * (y - vb.y)) / denom;
      let wW = ((vb.y - vh.y) * (x - vb.x) + (vh.x - vb.x) * (y - vb.y)) / denom;
      let wB = 1 - wH - wW;

      if (wH < 0) {
        const sum = Math.max(1e-6, wW + wB);
        wW = clamp(wW / sum, 0, 1);
        wB = 1 - wW;
        wH = 0;
      }
      if (wW < 0) {
        const sum = Math.max(1e-6, wH + wB);
        wH = clamp(wH / sum, 0, 1);
        wB = 1 - wH;
        wW = 0;
      }
      if (wB < 0) {
        const sum = Math.max(1e-6, wH + wW);
        wH = clamp(wH / sum, 0, 1);
        wW = 1 - wH;
        wB = 0;
      }

      const v = clamp(wH + wW, 0, 1);
      // Every saturation meets in the black corner, so it stays as it was.
      if (v > 1e-4) this.sat = clamp(wH / v, 0, 1) * 100;
      this.val = v * 100;
      this.emitWheelColor(commit);
    }
  }

  private emitWheelColor(commit: boolean): void {
    const rgb = hsvToRgb({ h: this.hue, s: this.sat, v: this.val });
    this.memory.sv = { s: this.sat, v: this.val, rgb };
    this.callbacks.onColorChange(rgb, { hue: this.hue, saturation: this.sat, commit });
  }

  private drawStudioHandle(x: number, y: number, fillCss: string, radius = 6.2): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fillCss;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
  }

  render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    ctx.clearRect(0, 0, this.size, this.size);

    const { cx, cy, outerR, innerR } = this.getGeometry();
    const ringMid = (outerR + innerR) * 0.5;
    ctx.drawImage(this.hueRingCanvas, 0, 0, this.size, this.size);

    const pureHue = hsvToRgb({ h: this.hue, s: 100, v: 100 });

    if (this.wheelShape === 'square') {
      const rect = getSvSquareRect(cx, cy, innerR);
      ctx.save();
      ctx.fillStyle = rgbToCss(pureHue);
      ctx.fillRect(rect.x, rect.y, rect.size, rect.size);

      const gradW = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.size, rect.y);
      gradW.addColorStop(0, 'rgba(255,255,255,1)');
      gradW.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradW;
      ctx.fillRect(rect.x, rect.y, rect.size, rect.size);

      const gradB = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.size);
      gradB.addColorStop(0, 'rgba(0,0,0,0)');
      gradB.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = gradB;
      ctx.fillRect(rect.x, rect.y, rect.size, rect.size);

      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.size - 1, rect.size - 1);
      ctx.restore();

      const hRad = hueToRingAngleRad(this.hue);
      const hx = cx + Math.cos(hRad) * ringMid;
      const hy = cy + Math.sin(hRad) * ringMid;
      this.drawStudioHandle(hx, hy, rgbToCss(pureHue), 5.6);

      const pt = svToSquarePoint(this.sat, this.val, rect);
      this.drawStudioHandle(pt.x, pt.y, rgbToCss(this.currentRgb), 6);

      ctx.restore();
      return;
    }

    const { hue: vh, white: vw, black: vb } = this.getTriangleVertices();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(vh.x, vh.y);
    ctx.lineTo(vw.x, vw.y);
    ctx.lineTo(vb.x, vb.y);
    ctx.closePath();
    ctx.clip();

    ctx.fillStyle = rgbToCss(pureHue);
    ctx.fillRect(0, 0, this.size, this.size);

    const midHB = { x: (vh.x + vb.x) * 0.5, y: (vh.y + vb.y) * 0.5 };
    const gradW = ctx.createLinearGradient(vw.x, vw.y, midHB.x, midHB.y);
    gradW.addColorStop(0, 'rgba(255,255,255,1)');
    gradW.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradW;
    ctx.fillRect(0, 0, this.size, this.size);

    const midHW = { x: (vh.x + vw.x) * 0.5, y: (vh.y + vw.y) * 0.5 };
    const gradB = ctx.createLinearGradient(vb.x, vb.y, midHW.x, midHW.y);
    gradB.addColorStop(0, 'rgba(0,0,0,1)');
    gradB.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradB;
    ctx.fillRect(0, 0, this.size, this.size);
    ctx.restore();

    const hRad = hueToRingAngleRad(this.hue);
    const hx = cx + Math.cos(hRad) * ringMid;
    const hy = cy + Math.sin(hRad) * ringMid;
    this.drawStudioHandle(hx, hy, rgbToCss(pureHue), 5.6);

    const v = this.val / 100;
    const s = this.sat / 100;
    const wH = v * s;
    const wW = v * (1 - s);
    const wB = 1 - v;
    const tx = vh.x * wH + vw.x * wW + vb.x * wB;
    const ty = vh.y * wH + vw.y * wW + vb.y * wB;
    this.drawStudioHandle(tx, ty, rgbToCss(this.currentRgb), 6);

    ctx.restore();
  }
}
