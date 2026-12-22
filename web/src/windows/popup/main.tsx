import '../../app.css';
import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createCleanup } from '../../cleanup';
import { ValueEditor } from '../../color/valueEditor';
import { CspBridgeClient } from '../../cspBridge';
import { frame } from '../../store/frame';
import { createPopupStore } from '../../store/popupStore';
import { subscribeThenFetch } from '../../subscribe';
import { applyTheme } from '../../theme';
import { App, type PickerMemory } from './App';

const csp = new CspBridgeClient();
const store = createPopupStore({ bridge: csp, frame });
const actions = store.getState();
const memory: PickerMemory = {
  wheelMemory: { sv: null },
  valueEditor: new ValueEditor({
    onPick: (rgb, commit) => actions.applyColor(rgb, { commit, keepLockedL: true }),
    onValue: actions.applyValue,
  }),
};

const root = createRoot(document.getElementById('popup-app')!);
// Synchronous, so everything is mounted before the first event can arrive.
flushSync(() =>
  root.render(
    <StrictMode>
      <App store={store} {...memory} />
    </StrictMode>
  )
);

const cleanup = createCleanup();
cleanup.add(() => root.unmount());
window.addEventListener('beforeunload', cleanup.run);
if (import.meta.hot) {
  import.meta.hot.dispose(cleanup.run);
}

async function init(): Promise<void> {
  const unlistenSettings = await subscribeThenFetch({
    label: 'settings',
    subscribe: (cb) => csp.onSettingsChanged(cb),
    fetch: () => csp.getSettings(),
    apply: (next) => {
      applyTheme(next.theme);
      actions.applyAppSettings(next);
    },
  });
  if (unlistenSettings) cleanup.add(unlistenSettings);

  cleanup.add(
    await csp.onPopupOpen((rgb) => {
      // Rust shows the window right after sending this, without waiting for the page. Put pending
      // layout and the new color on screen now, or the popup flashes what it showed last.
      flushSync(() => actions.open(rgb));
      frame.flush();
    })
  );
  cleanup.add(await csp.onColorChanged(actions.receiveCspColor));
  cleanup.add(await csp.onPickerPrefsSync(actions.receivePickerPrefs));
  cleanup.add(await csp.onPickerColorSync(actions.receiveMainColor));

  // The hidden window gets no animation frames.
  frame.flush();
}

void init();
