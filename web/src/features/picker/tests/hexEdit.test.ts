import { describe, expect, it } from 'vitest';
import { resolveHexEdit } from '../hexEdit';

const CURRENT = { r: 128, g: 82, b: 205 };

describe('resolveHexEdit', () => {
  it('commits only a new, valid color', () => {
    expect(resolveHexEdit('#8052CD', '#ff0000', CURRENT)).toEqual({ r: 255, g: 0, b: 0 });
    expect(resolveHexEdit('#8052CD', '#8052CD', CURRENT)).toBeNull();
    expect(resolveHexEdit('#8052CD', ' 8052cd ', CURRENT)).toBeNull();
    expect(resolveHexEdit('#8052CD', '#80', CURRENT)).toBeNull();
  });

  it('does not push the old text back if CSP changed the color while the field had focus', () => {
    expect(resolveHexEdit('#8052CD', '#8052CD', { r: 1, g: 2, b: 3 })).toBeNull();
  });
});
