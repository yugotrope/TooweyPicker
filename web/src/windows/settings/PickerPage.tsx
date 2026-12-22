import { useMemo } from 'react';
import { useStore } from 'zustand';
import { Group } from '../../components/Group';
import type { LaunchPosition, PopupSize } from '../../cspBridge';
import type { HotkeyField } from '../../store/settingsWindowStore';
import { ChoiceRow, Heading, PictureChoice, Row, type StoreProps, ToggleRow } from './controls';
import { renderLumaPreviewDataUrl, renderWheelPreviewDataUrl } from './previewImages';
import { type RecorderProps, useHotkeyRecorder } from './useHotkeyRecorder';

const HOTKEY_HELP =
  'Click, then press keys or a mouse button. Backspace turns it off, Escape cancels.';

/** Row by row; the cursor is in the middle. */
const POSITIONS: [LaunchPosition | null, string][] = [
  ['topLeft', 'Top left'], ['top', 'Top'], ['topRight', 'Top right'],
  ['left', 'Left'], [null, ''], ['right', 'Right'],
  ['bottomLeft', 'Bottom left'], ['bottom', 'Bottom'], ['bottomRight', 'Bottom right'],
];

const PREVIEW_SIZE: Record<PopupSize, [width: number, height: number]> = {
  small: [33, 39],
  medium: [38, 44],
  large: [44, 50],
};

function WheelShapeChoice({ store }: StoreProps) {
  const items = useMemo(
    () =>
      [
        ['triangle', 'Triangle', renderWheelPreviewDataUrl('triangle')],
        ['square', 'Square', renderWheelPreviewDataUrl('square')],
      ] as const,
    []
  );
  return <PictureChoice store={store} field="wheelShape" label="Wheel shape" items={items} />;
}

function PaletteChoice({ store }: StoreProps) {
  const strongColor = useStore(store, (s) => s.settings.chromaticLumaSlider);
  const focused = useMemo(() => renderLumaPreviewDataUrl('focused'), []);
  const full = useMemo(() => renderLumaPreviewDataUrl('full', strongColor), [strongColor]);
  return (
    <PictureChoice
      store={store}
      field="lumaMode"
      label="Luma Palette"
      items={[
        ['focused', 'Focused', focused],
        ['full', 'Full', full],
      ]}
    />
  );
}

function PositionGrid({ store }: StoreProps) {
  const launchPosition = useStore(store, (s) => s.settings.launchPosition);
  return (
    <Group
      label="Where the picker opens, around the cursor"
      className="grid w-fit grid-cols-3 gap-1.5"
    >
      {POSITIONS.map(([value, label]) =>
        value ? (
          <button
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={value === launchPosition}
            className="size-9 rounded-[5px] bg-raised ring-1 ring-edge ring-inset hover:bg-line aria-pressed:bg-ink"
            onClick={() => store.getState().save({ launchPosition: value })}
            key={value}
          />
        ) : (
          <span className="grid size-9 place-items-center" key="cursor">
            <span className="size-2 rounded-full bg-ink" />
          </span>
        )
      )}
    </Group>
  );
}

/** The popup and the cursor at about a sixth of their real size. */
function PositionPreview({ store }: StoreProps) {
  const launchPosition = useStore(store, (s) => s.settings.launchPosition);
  const [width, height] = useStore(store, (s) => PREVIEW_SIZE[s.settings.popupSize]);
  const index = POSITIONS.findIndex(([value]) => value === launchPosition);
  const left = [105 - width - 10, 105 - width / 2, 115][index % 3];
  const top = [66 - height - 10, 66 - height / 2, 76][Math.floor(index / 3)];
  return (
    <div
      className="relative h-[132px] w-[210px] overflow-hidden rounded-ui bg-ground"
      aria-hidden="true"
    >
      <span className="absolute top-1/2 left-1/2 -mt-1 -ml-1 size-2 rounded-full bg-ink" />
      <span
        className="absolute grid place-items-center rounded-[5px] bg-panel ring-1 ring-edge"
        style={{ width, height, left, top }}
      >
        <span className="aspect-square w-[64%] rounded-full border-4 border-edge" />
      </span>
    </div>
  );
}

interface HotkeyButtonProps extends StoreProps {
  field: HotkeyField;
  label: string;
  recorder: RecorderProps;
}

function HotkeyButton({ store, field, label, recorder }: HotkeyButtonProps) {
  const hotkey = useStore(store, (s) => s.settings[field]);
  const recording = useStore(store, (s) => s.recording === field);
  const text = recording ? 'Press keys' : hotkey.vk === 0 ? 'Off' : hotkey.label;
  return (
    <button
      type="button"
      className="btn min-w-24"
      title={HOTKEY_HELP}
      aria-label={`${label}: ${text}`}
      aria-pressed={recording}
      {...recorder}
    >
      {text}
    </button>
  );
}

export function PickerPage({ store }: StoreProps) {
  const enabled = useStore(store, (s) => s.settings.dynamicPopupEnabled);
  const recorderFor = useHotkeyRecorder(store);
  return (
    <>
      <div inert={!enabled}>
        <Heading>Look</Heading>
        <ChoiceRow
          store={store}
          field="defaultPickerMode"
          label="Opens with"
          items={[
            ['wheel', 'Wheel'],
            ['luma', 'Luma Palette'],
          ]}
        />
        <div className="flex gap-5 py-2">
          <WheelShapeChoice store={store} />
          <PaletteChoice store={store} />
        </div>
        <ToggleRow
          store={store}
          field="chromaticLumaSlider"
          label="Keep color strong at the ends"
          help="For the value scale in Full. Off lets it fade to black and white."
        />
        <ChoiceRow
          store={store}
          field="popupSize"
          label="Size"
          items={[
            ['small', 'Small'],
            ['medium', 'Medium'],
            ['large', 'Large'],
          ]}
        />
        <Heading>How to open it</Heading>
        <ToggleRow store={store} field="triggerAltClick" label="Alt + click" />
        <ToggleRow store={store} field="triggerRightClick" label="Right-click or pen button" />
        <ToggleRow store={store} field="triggerEyedropperTool" label="Eyedropper tool (I)" />
        <Row label="Shortcut">
          <HotkeyButton
            store={store}
            field="summonHotkey"
            label="Shortcut to open the picker"
            recorder={recorderFor('summonHotkey')}
          />
        </Row>
        <Heading>Where it opens</Heading>
        <div className="flex items-center gap-8 pt-2">
          <PositionGrid store={store} />
          <PositionPreview store={store} />
        </div>
      </div>
      <Heading>Model color</Heading>
      <Row label="Set Base from Clip Studio Paint" help="Works even when the picker is off.">
        <HotkeyButton
          store={store}
          field="baseColorHotkey"
          label="Shortcut to set Base"
          recorder={recorderFor('baseColorHotkey')}
        />
      </Row>
    </>
  );
}
