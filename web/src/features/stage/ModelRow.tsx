import { type ChangeEvent, type RefObject, useRef } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { Viewport3D } from '../../canvas/viewport3d';
import { Group } from '../../components/Group';
import { Pick } from '../../components/Pick';
import type { StoreProps } from '../../store/appStore';

interface ModelRowProps extends StoreProps {
  viewport: RefObject<Viewport3D | null>;
}

export function ModelRow({ store, viewport }: ModelRowProps) {
  const { showModel, toggleAnglePad, toggleBlur, copyImage } = store.getState();
  const { model, customModelActive, anglePadOpen, blurViewport } = useStore(
    store,
    useShallow((s) => ({
      model: s.model,
      customModelActive: s.customModelActive,
      anglePadOpen: s.anglePadOpen,
      blurViewport: s.blurViewport,
    }))
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const importFile = ({ currentTarget: input }: ChangeEvent<HTMLInputElement>) => {
    const file = input.files?.[0];
    if (file) void viewport.current!.loadCustomFile(file);
    // Or picking the same file again would not count as a change.
    input.value = '';
  };
  return (
    <div className="flex h-7 shrink-0 items-center justify-between px-3">
      <Group label="Model" className="flex gap-3.5">
        <Pick
          label="Head"
          pressed={!customModelActive && model === 'planar'}
          onClick={() => showModel('planar')}
        />
        <Pick
          label="Sphere"
          pressed={!customModelActive && model === 'sphere'}
          onClick={() => showModel('sphere')}
        />
        <Pick
          label="Import"
          title="Import a .glb, .obj or .stl model, or drop one on the canvas"
          pressed={customModelActive}
          onClick={() => fileInput.current!.click()}
        />
        <input
          type="file"
          accept=".glb,.gltf,.obj,.stl"
          hidden
          onChange={importFile}
          ref={fileInput}
        />
      </Group>
      <span className="flex gap-3.5">
        <Pick
          label="Angle"
          title="Show view angles"
          pressed={anglePadOpen}
          hidden={model === 'sphere' && !customModelActive}
          onClick={toggleAnglePad}
        />
        <Pick
          label="Blur"
          title="Soften the model, so picks are smooth"
          pressed={blurViewport}
          onClick={toggleBlur}
        />
        <Pick
          label="Copy"
          title="Copy the model as an image"
          onClick={() => void copyImage(() => viewport.current!.exportPngDataUrl())}
        />
      </span>
    </div>
  );
}
