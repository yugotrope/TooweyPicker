import { useRef } from 'react';
import { useStore } from 'zustand';
import type { Viewport3D } from '../../canvas/viewport3d';
import { Toast } from '../../components/Toast';
import { ColorPanel, type PickerMemory } from '../../features/picker/ColorPanel';
import { LightRamp } from '../../features/stage/LightRamp';
import { ModelRow } from '../../features/stage/ModelRow';
import { SliderStrip } from '../../features/stage/SliderStrip';
import { Stage } from '../../features/stage/Stage';
import { TargetTabs } from '../../features/stage/TargetTabs';
import type { StoreProps } from '../../store/appStore';
import { useGestureStart } from '../../store/useGestureStart';
import { TitleBar } from './TitleBar';

function MessageToast({ store }: StoreProps) {
  const toast = useStore(store, (s) => s.toast);
  return <Toast message={toast} ms={2200} role="status" />;
}

export function App({ store, ...memory }: StoreProps & PickerMemory) {
  const gesture = useGestureStart(store);
  // Filled by `Stage`. It mounts before the panel, whose presets draw their thumbnails with it.
  const viewport = useRef<Viewport3D>(null);
  return (
    <div className="flex h-screen flex-col bg-ground">
      <TitleBar store={store} />
      <ModelRow store={store} viewport={viewport} />
      <SliderStrip store={store} />
      <Stage store={store} gesture={gesture} viewport={viewport} />
      <LightRamp store={store} />
      <TargetTabs store={store} />
      <ColorPanel store={store} gesture={gesture} viewport={viewport} {...memory} />
      <MessageToast store={store} />
    </div>
  );
}
