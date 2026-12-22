import { useRef } from 'react';
import { useStore } from 'zustand';
import { LumaPaletteWidget } from '../../canvas/lumaPalette';
import type { ValueEditor } from '../../color/valueEditor';
import { useWidget } from '../../components/useWidget';
import { ValueScale } from '../../components/ValueScale';
import type { StoreProps } from '../../store/appStore';
import { selectPalette, selectPaletteScale } from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';
import { HexField } from './HexField';
import { Swatch } from './readouts';

export function PalettePane({ store, editor }: StoreProps & { editor: ValueEditor }) {
  const hidden = useStore(store, (s) => s.view.tab !== 'luma');
  const host = useRef<HTMLDivElement>(null);
  const palette = useWidget(
    host,
    (el) => new LumaPaletteWidget(el, editor, store.getState().stageSize)
  );
  useBindFrame(store, selectPalette, (s) => {
    editor.sync(s.currentColor, s.lockedOklabL);
    palette.current!.setSize(s.stageSize);
    palette.current!.render(s.lumaMode);
  });
  return (
    <div className="flex h-full gap-3" hidden={hidden}>
      <div className="size-(--stage) shrink-0 overflow-hidden rounded-ui" ref={host} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Swatch store={store} height="h-12" />
        <HexField store={store} className="w-full shrink-0 px-0.5 text-center" />
        <div className="min-h-0 flex-1 py-2">
          <ValueScale store={store} select={selectPaletteScale} editor={editor} orientation="vertical" />
        </div>
      </div>
    </div>
  );
}
