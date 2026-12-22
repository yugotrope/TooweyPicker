// @vitest-environment happy-dom
import { render } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { pointer } from '../../tests/dom';
import { useDrag } from '../useDrag';

function Pad({ move }: { move: (x: number, y: number, commit: boolean) => void }) {
  const pad = useRef<HTMLDivElement>(null);
  useDrag(pad, move);
  return <div ref={pad} />;
}

it('reports a drag in progress to the latest handler', () => {
  const [first, second] = [vi.fn(), vi.fn()];
  const { container, rerender } = render(<Pad move={first} />);
  const pad = container.firstElementChild!;
  pointer(pad, 'pointerdown');
  rerender(<Pad move={second} />);
  pointer(pad, 'pointerup');
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledExactlyOnceWith(0, 0, true);
});
