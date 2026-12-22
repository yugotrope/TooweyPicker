import { ChoiceRow, Heading, type StoreProps, ToggleRow } from './controls';

export function WindowPage({ store }: StoreProps) {
  return (
    <div className="pt-2">
      <ToggleRow
        store={store}
        field="autoHideWithCsp"
        label="Hide when Clip Studio Paint is not in front"
      />
      <ToggleRow
        store={store}
        field="liveSync"
        label="Send colors while dragging"
        help="Off sends a color only when you let go."
      />
      <ChoiceRow
        store={store}
        field="theme"
        label="Theme"
        items={[
          ['dark', 'Dark'],
          ['light', 'Light'],
        ]}
      />
      <Heading>Credits</Heading>
      <div className="flex flex-col gap-1.5 text-ink-2 select-text">
        <p>
          <b className="text-ink">Asaro Head</b> by AgentSCAD, CC BY-SA 4.0, combined and converted
          to GLB.
          <br />
          cults3d.com/en/3d-model/art/asaro-head
          <br />
          creativecommons.org/licenses/by-sa/4.0
        </p>
        <p>
          <b className="text-ink">Schibsted Grotesk</b> typeface, SIL Open Font License 1.1.
        </p>
        <p>
          <b className="text-ink">Lucide</b> icons, ISC License.
        </p>
      </div>
    </div>
  );
}
