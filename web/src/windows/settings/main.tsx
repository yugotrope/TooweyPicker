import '../../app.css';
import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createCleanup } from '../../cleanup';
import { CspBridgeClient } from '../../cspBridge';
import { createSettingsWindowStore } from '../../store/settingsWindowStore';
import { subscribeThenFetch } from '../../subscribe';
import { applyTheme } from '../../theme';
import { App } from './App';

const csp = new CspBridgeClient();
const store = createSettingsWindowStore({ bridge: csp });
const actions = store.getState();

const cleanup = createCleanup();
window.addEventListener('beforeunload', cleanup.run);
if (import.meta.hot) {
  import.meta.hot.dispose(cleanup.run);
}

cleanup.add(store.subscribe((s) => s.settings.theme, applyTheme, { fireImmediately: true }));
const root = createRoot(document.getElementById('settings-app')!);
cleanup.add(() => root.unmount());
// Synchronous, so everything is mounted before the first event can arrive.
flushSync(() =>
  root.render(
    <StrictMode>
      <App store={store} />
    </StrictMode>
  )
);

/** Not after the settings and the status: the main window may ask for a page before they load. */
async function listenForWindowEvents(): Promise<void> {
  cleanup.add(
    await csp.onSettingsOpenTab((page) => {
      if (page === 'connection' || page === 'window' || page === 'picker') actions.openPage(page);
    })
  );
  cleanup.add(await csp.onSettingsHidden(actions.cancelRecording));
}

async function init(): Promise<void> {
  const unlistenSettings = await subscribeThenFetch({
    label: 'settings',
    subscribe: (cb) => csp.onSettingsChanged(cb),
    fetch: () => csp.getSettings(),
    apply: actions.receiveSettings,
  });
  if (unlistenSettings) cleanup.add(unlistenSettings);

  const unlistenStatus = await subscribeThenFetch({
    label: 'CSP status',
    subscribe: (cb) => csp.onStatusChanged(cb),
    fetch: () => csp.getStatus(),
    apply: actions.receiveCspStatus,
  });
  if (unlistenStatus) cleanup.add(unlistenStatus);
}

void listenForWindowEvents();
void init();
