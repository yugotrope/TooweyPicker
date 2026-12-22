import { type Ref, useImperativeHandle, useRef } from 'react';
import { useStore } from 'zustand';
import { Viewport3D } from '../../canvas/viewport3d';
import { Pick } from '../../components/Pick';
import { useWidget } from '../../components/useWidget';
import type { AppData, StoreProps } from '../../store/appStore';
import { selectViewport } from '../../store/slices';
import { useBindFrame } from '../../store/useBindFrame';
import type { GestureHandlers } from '../../store/useGestureStart';

interface StageProps extends StoreProps {
  gesture: GestureHandlers;
  /** The window's only viewport, and so its only WebGL context. */
  viewport: Ref<Viewport3D>;
}

const selectAnglePad = (s: AppData) => s.anglePadOpen;

function ViewportHost({ store, gesture, viewport }: StageProps) {
  const host = useRef<HTMLDivElement>(null);
  const widget = useWidget(host, (el) => {
    const actions = store.getState();
    return new Viewport3D(el, {
      onSampleColor: actions.sampleColor,
      onKeyPosChange: actions.setKeyPos,
      onRimChange: actions.setRim,
      onModelRotate: actions.rotateModel,
      onCustomModelLoaded: actions.customModelLoaded,
      onCustomModelError: actions.notify,
    });
  });
  // After every mount, so the others never keep the one that Strict Mode disposed.
  useImperativeHandle(viewport, () => widget.current!, [widget]);
  // Before the viewport's own state, because opening the pad redraws with the state drawn last.
  useBindFrame(store, selectAnglePad, (open) => widget.current!.setAnglePadOpen(open));
  useBindFrame(store, selectViewport, (s) => widget.current!.update(s));
  return <div className="absolute inset-0" {...gesture} ref={host} />;
}

export function Stage({ store, ...host }: StageProps) {
  const { selectMaterial, swapMaterials } = store.getState();
  const slot = useStore(store, (s) => s.activeMaterialSlot);
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <ViewportHost store={store} {...host} />
      <div className="absolute bottom-0 left-1 flex gap-3.5 rounded-tr-ui bg-ground px-2 pb-0.5">
        <Pick
          label="Mat 1"
          title="Show and edit material 1"
          pressed={slot === 0}
          onClick={() => selectMaterial(0)}
        />
        <Pick
          label="Mat 2"
          title="Show and edit material 2"
          pressed={slot === 1}
          onClick={() => selectMaterial(1)}
        />
      </div>
      <div className="absolute right-1 bottom-0 rounded-tl-ui bg-ground px-2 pb-0.5">
        <Pick label="Swap mats" title="Swap Mat 1 and Mat 2" onClick={swapMaterials} />
      </div>
    </div>
  );
}
