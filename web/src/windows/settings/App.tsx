import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { MARK, WORDMARK } from '../../components/Brand';
import { CLOSE_ICON } from '../../components/Icons';
import { Toast } from '../../components/Toast';
import type { SettingsPage } from '../../store/settingsWindowStore';
import { ConnectionPage } from './ConnectionPage';
import { type StoreProps, Toggle } from './controls';
import { PickerPage } from './PickerPage';
import { WindowPage } from './WindowPage';

const PAGE_TITLES: Record<SettingsPage, string> = {
  connection: 'Connection',
  window: 'Window',
  picker: 'Dynamic Color Picker',
};
const PAGES = Object.keys(PAGE_TITLES) as SettingsPage[];

function TitleBar({ store }: StoreProps) {
  return (
    <header className="flex h-10 shrink-0 items-center pr-1.5 pl-4">
      <div
        className="drag-region flex h-full flex-1 items-center gap-2.5"
        data-tauri-drag-region=""
      >
        {MARK}
        {WORDMARK}
        <span className="text-ink-2">Settings</span>
      </div>
      <button
        type="button"
        className="win"
        aria-label="Close settings"
        title="Close settings"
        onClick={store.getState().closeWindow}
      >
        {CLOSE_ICON}
      </button>
    </header>
  );
}

function Navigation({ store }: StoreProps) {
  const { openPage, resetSettings } = store.getState();
  const current = useStore(store, (s) => s.page);
  return (
    <nav className="flex w-48 shrink-0 flex-col gap-0.5 pt-1" aria-label="Settings pages">
      {PAGES.map((page) => (
        <button
          type="button"
          className="ml-2 rounded-l-ui px-3 py-2 text-left text-base whitespace-nowrap text-ink-2 hover:text-ink aria-pressed:bg-panel aria-pressed:font-bold aria-pressed:text-ink"
          aria-pressed={page === current}
          onClick={() => openPage(page)}
          key={page}
        >
          {PAGE_TITLES[page]}
        </button>
      ))}
      <span className="flex-1" />
      <span className="px-5 py-4">
        <button type="button" className="pick" onClick={resetSettings}>
          Reset to defaults
        </button>
      </span>
    </nav>
  );
}

interface PageProps extends StoreProps {
  page: SettingsPage;
  control?: ReactNode;
  children: ReactNode;
}

/** Every page stays mounted, so a typed address and a running recording survive a page change. */
function Page({ store, page, control, children }: PageProps) {
  const hidden = useStore(store, (s) => s.page !== page);
  return (
    <section hidden={hidden}>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">{PAGE_TITLES[page]}</h1>
        {control}
      </div>
      {children}
    </section>
  );
}

function Pages({ store }: StoreProps) {
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(
    () =>
      store.subscribe(
        (s) => s.pageOpenCount,
        () => {
          main.current!.scrollTop = 0;
        }
      ),
    [store]
  );
  return (
    <main
      className="min-w-0 flex-1 overflow-y-auto rounded-tl-ui bg-panel px-6 pt-5 pb-8"
      ref={main}
    >
      <Page store={store} page="connection">
        <ConnectionPage store={store} />
      </Page>
      <Page store={store} page="window">
        <WindowPage store={store} />
      </Page>
      <Page
        store={store}
        page="picker"
        control={
          <Toggle store={store} field="dynamicPopupEnabled" label="Dynamic Color Picker" />
        }
      >
        <PickerPage store={store} />
      </Page>
    </main>
  );
}

function SaveErrorToast({ store }: StoreProps) {
  const toast = useStore(store, (s) => s.toast);
  return <Toast message={toast} ms={4000} role="alert" />;
}

export function App({ store }: StoreProps) {
  return (
    <div className="flex h-screen flex-col bg-ground">
      <TitleBar store={store} />
      <div className="flex min-h-0 flex-1">
        <Navigation store={store} />
        <Pages store={store} />
      </div>
      <SaveErrorToast store={store} />
    </div>
  );
}
