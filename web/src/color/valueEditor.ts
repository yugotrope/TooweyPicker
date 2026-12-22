import type { RGB } from './conversions';
import { type ValueMemory, resolveValueMemory } from './valueScale';

interface ValueEditorCallbacks {
  /** A palette pick: the value stays. */
  onPick: (rgb: RGB, commit: boolean) => void;
  /** A value scale edit: `L` is the new locked value. */
  onValue: (L: number, rgb: RGB, commit: boolean) => void;
}

/** Shared by a palette and its value scales, so an edit on one keeps the other's coordinates. */
export class ValueEditor {
  memory: ValueMemory = resolveValueMemory(null, { r: 128, g: 82, b: 205 }, 0.55);

  constructor(readonly callbacks: ValueEditorCallbacks) {}

  sync(rgb: RGB, L: number): void {
    this.memory = resolveValueMemory(this.memory, rgb, L);
  }
}
