import { vi } from 'vitest';

/** Stands in for `THREE.WebGLRenderer`, because happy-dom has no WebGL. */
export class FakeRenderer {
  static made: FakeRenderer[] = [];
  domElement = document.createElement('canvas');
  shadowMap = {};
  pixelRatio = 1;
  getPixelRatio = () => this.pixelRatio;
  setPixelRatio = vi.fn((ratio: number) => {
    this.pixelRatio = ratio;
  });
  setSize = vi.fn();
  render = vi.fn();
  clear = vi.fn();
  getRenderTarget = vi.fn(() => null);
  setRenderTarget = vi.fn();
  readRenderTargetPixels = vi.fn();
  dispose = vi.fn();
  forceContextLoss = vi.fn();
  constructor() {
    FakeRenderer.made.push(this);
  }
}
