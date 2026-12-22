import { getCurrentWindow } from '@tauri-apps/api/window';
import { useStore } from 'zustand';
import { MARK, WORDMARK } from '../../components/Brand';
import { CLOSE_ICON, MINIMIZE_ICON, SETTINGS_ICON } from '../../components/Icons';
import { isTauri } from '../../cspBridge';
import { describeStatus } from '../../cspStatus';
import type { StoreProps } from '../../store/appStore';

const minimize = () => {
  if (isTauri) void getCurrentWindow().minimize();
};
const close = () => {
  if (isTauri) void getCurrentWindow().close();
};

function ConnectionButton({ store }: StoreProps) {
  const { connectOrOpenSettings } = store.getState();
  const status = useStore(store, (s) => s.cspStatus);
  const text = describeStatus(status);
  return (
    <button
      type="button"
      className="flex items-center gap-1.5 rounded-ui px-2 py-1 whitespace-nowrap hover:underline"
      title={text.hint}
      onClick={connectOrOpenSettings}
    >
      <span className="csp-dot" data-state={status.state} />
      <span role="status">{text.short}</span>
    </button>
  );
}

export function TitleBar({ store }: StoreProps) {
  const { openSettings } = store.getState();
  return (
    <header className="flex h-9 shrink-0 items-center pr-1 pl-2.5">
      <div className="drag-region flex h-full flex-1 items-center gap-2" data-tauri-drag-region="">
        {MARK}
        {WORDMARK}
      </div>
      <ConnectionButton store={store} />
      <button
        type="button"
        className="win"
        aria-label="Open settings"
        title="Settings"
        onClick={openSettings}
      >
        {SETTINGS_ICON}
      </button>
      <button
        type="button"
        className="win"
        aria-label="Minimize window"
        title="Minimize"
        onClick={minimize}
      >
        {MINIMIZE_ICON}
      </button>
      <button
        type="button"
        className="win"
        aria-label="Close window"
        title="Close"
        onClick={close}
      >
        {CLOSE_ICON}
      </button>
    </header>
  );
}
