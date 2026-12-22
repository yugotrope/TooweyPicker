import { expect, it } from 'vitest';
import { inkOn } from '../contrast';

it('writes on a swatch in the ink that contrasts more', () => {
  expect(inkOn({ r: 0, g: 0, b: 0 })).toBe('#ffffff');
  expect(inkOn({ r: 255, g: 242, b: 218 })).toBe('#000000');
});
