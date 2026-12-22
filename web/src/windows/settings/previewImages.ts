import {
  clampOklabToSrgbAtL,
  hsvToRgb,
  rgbToCss,
  rgbToYcbcr,
  ycbcrToClampedRgb,
} from '../../color/conversions';
import {
  type LumaPaletteMode,
  fullSquarePointToOklab,
  getOklabLRangeForAB,
  renderLumaPalette,
} from '../../color/oklabSlice';
import { getSvSquareRect, hueToRingAngleRad } from '../../color/wheelMath';
import type { WheelShape } from '../../state';

function drawIndicator(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fillCss: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r + 1.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fillCss;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();
}

export function renderWheelPreviewDataUrl(shape: WheelShape): string {
  const hueDeg = 220;
  const size = 64;
  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const outerR = size * 0.46;
  const ringW = 6.5;
  const innerR = outerR - ringW;
  const ringMid = (outerR + innerR) * 0.5;

  for (let deg = 0; deg < 360; deg += 2) {
    ctx.beginPath();
    ctx.arc(cx, cy, ringMid, hueToRingAngleRad(deg - 1), hueToRingAngleRad(deg + 2));
    ctx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
    ctx.lineWidth = ringW;
    ctx.stroke();
  }

  const pureHue = hsvToRgb({ h: hueDeg, s: 100, v: 100 });

  if (shape === 'square') {
    const rect = getSvSquareRect(cx, cy, innerR);
    ctx.save();
    ctx.fillStyle = rgbToCss(pureHue);
    ctx.fillRect(rect.x, rect.y, rect.size, rect.size);

    const gw = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.size, rect.y);
    gw.addColorStop(0, 'rgba(255,255,255,1)');
    gw.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gw;
    ctx.fillRect(rect.x, rect.y, rect.size, rect.size);

    const gb = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.size);
    gb.addColorStop(0, 'rgba(0,0,0,0)');
    gb.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = gb;
    ctx.fillRect(rect.x, rect.y, rect.size, rect.size);

    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(rect.x + 0.4, rect.y + 0.4, rect.size - 0.8, rect.size - 0.8);
    ctx.restore();

    const sampleRgb = hsvToRgb({ h: hueDeg, s: 68, v: 78 });
    drawIndicator(
      ctx,
      rect.x + rect.size * 0.68,
      rect.y + rect.size * 0.22,
      3.4,
      rgbToCss(sampleRgb)
    );
  } else {
    const triR = innerR - 2;
    const vh = { x: cx + triR, y: cy };
    const vw = {
      x: cx + Math.cos((-2 * Math.PI) / 3) * triR,
      y: cy + Math.sin((-2 * Math.PI) / 3) * triR,
    };
    const vb = {
      x: cx + Math.cos((2 * Math.PI) / 3) * triR,
      y: cy + Math.sin((2 * Math.PI) / 3) * triR,
    };

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(vh.x, vh.y);
    ctx.lineTo(vw.x, vw.y);
    ctx.lineTo(vb.x, vb.y);
    ctx.closePath();
    ctx.clip();

    ctx.fillStyle = rgbToCss(pureHue);
    ctx.fillRect(0, 0, size, size);

    const midHB = { x: (vh.x + vb.x) * 0.5, y: (vh.y + vb.y) * 0.5 };
    const gw = ctx.createLinearGradient(vw.x, vw.y, midHB.x, midHB.y);
    gw.addColorStop(0, 'rgba(255,255,255,1)');
    gw.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gw;
    ctx.fillRect(0, 0, size, size);

    const midHW = { x: (vh.x + vw.x) * 0.5, y: (vh.y + vw.y) * 0.5 };
    const gb = ctx.createLinearGradient(vb.x, vb.y, midHW.x, midHW.y);
    gb.addColorStop(0, 'rgba(0,0,0,1)');
    gb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gb;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();

    const sampleRgb = hsvToRgb({ h: hueDeg, s: 65, v: 78 });
    const v = 0.78;
    const s = 0.65;
    const tx = vh.x * (v * s) + vw.x * (v * (1 - s)) + vb.x * (1 - v);
    const ty = vh.y * (v * s) + vw.y * (v * (1 - s)) + vb.y * (1 - v);
    drawIndicator(ctx, tx, ty, 3.4, rgbToCss(sampleRgb));
  }

  const hRad = hueToRingAngleRad(hueDeg);
  drawIndicator(
    ctx,
    cx + Math.cos(hRad) * ringMid,
    cy + Math.sin(hRad) * ringMid,
    3,
    rgbToCss(pureHue)
  );

  return canvas.toDataURL('image/png');
}

export function renderLumaPreviewDataUrl(mode: LumaPaletteMode, chromaticSlider = true): string {
  const L = 0.66;
  const width = 64;
  const height = 64;
  const sqSize = 52;
  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const off = document.createElement('canvas');
  off.width = sqSize * dpr;
  off.height = sqSize * dpr;
  const offCtx = off.getContext('2d')!;
  renderLumaPalette(offCtx, sqSize * dpr, L, mode);

  const sqX = (width - sqSize) * 0.5;
  const sqY = 1;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(sqX, sqY, sqSize, sqSize, 4);
  ctx.clip();
  ctx.drawImage(off, sqX, sqY, sqSize, sqSize);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.roundRect(sqX + 0.4, sqY + 0.4, sqSize - 0.8, sqSize - 0.8, 4);
  ctx.stroke();

  // Mini luminance bar underneath
  const barX = sqX;
  const barY = sqY + sqSize + 4;
  const barW = sqSize;
  const barH = 6;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 3);
  ctx.clip();
  if (mode === 'focused') {
    ctx.fillStyle = '#2b2b2b';
    ctx.fillRect(barX, barY, barW, barH);
    const range = getOklabLRangeForAB(0.1, 0.06) ?? { minL: 0.2, maxL: 0.85 };
    const rx = barX + range.minL * barW;
    const rw = Math.max(4, (range.maxL - range.minL) * barW);
    const g = ctx.createLinearGradient(rx, 0, rx + rw, 0);
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const sampleL = range.minL + (range.maxL - range.minL) * t;
      g.addColorStop(t, rgbToCss(clampOklabToSrgbAtL(sampleL, 0.1, 0.06).rgb));
    }
    ctx.fillStyle = g;
    ctx.fillRect(rx, barY, rw, barH);
  } else if (chromaticSlider) {
    const sample = rgbToYcbcr({ r: 0, g: 212, b: 255 });
    const g = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      g.addColorStop(t, rgbToCss(ycbcrToClampedRgb({ y: t, cb: sample.cb, cr: sample.cr })));
    }
    ctx.fillStyle = g;
    ctx.fillRect(barX, barY, barW, barH);
  } else {
    const g = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      g.addColorStop(t, rgbToCss(fullSquarePointToOklab(0.55, 0.35, t).rgb));
    }
    ctx.fillStyle = g;
    ctx.fillRect(barX, barY, barW, barH);
  }
  ctx.restore();

  const thumbX = barX + L * barW;
  ctx.beginPath();
  ctx.arc(thumbX, barY + barH * 0.5, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#181818';
  ctx.stroke();

  return canvas.toDataURL('image/png');
}
