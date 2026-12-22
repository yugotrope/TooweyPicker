import '../../app.css';
import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createCleanup } from '../../cleanup';
import { createSliderMemory } from '../../color/colorMemory';
import { ValueEditor } from '../../color/valueEditor';
import { CspBridgeClient } from '../../cspBridge';
import type { PickerMemory } from '../../features/picker/ColorPanel';
import { createAppStore } from '../../store/appStore';
import { frame } from '../../store/frame';
import { subscribeThenFetch } from '../../subscribe';
import { applyTheme } from '../../theme';
import { App } from './App';

/** Paints what is pending now. React goes first, or a commit could show half of a change. */
function paintNow(): void {
  flushSync(() => {});
  frame.flush();
}

const csp = new CspBridgeClient();
const store = createAppStore({ bridge: csp, frame: { flush: paintNow } });
const actions = store.getState();
const memory: PickerMemory = {
  wheelMemory: { sv: null },
  sliderMemory: createSliderMemory(),
  valueEditor: new ValueEditor({
    onPick: (rgb, commit) => actions.applyColorToActiveTarget(rgb, { commit, keepLockedL: true }),
    onValue: actions.applyValue,
  }),
};

const cleanup = createCleanup();
window.addEventListener('beforeunload', cleanup.run);
if (import.meta.hot) {
  import.meta.hot.dispose(cleanup.run);
}

const STAGE_QUERY = window.matchMedia('(max-height: 750px)');
const syncStageSize = () => actions.setStageSize(STAGE_QUERY.matches ? 220 : 244);
STAGE_QUERY.addEventListener('change', syncStageSize);
cleanup.add(() => STAGE_QUERY.removeEventListener('change', syncStageSize));
syncStageSize();

// Pause CSS animations only when hidden or minimized, never on window.blur: the overlay is
// unfocused by design while in use.
const syncVisibility = () =>
  document.documentElement.toggleAttribute(
    'data-window-inactive',
    document.visibilityState === 'hidden'
  );
document.addEventListener('visibilitychange', syncVisibility);
cleanup.add(() => document.removeEventListener('visibilitychange', syncVisibility));
syncVisibility();

const root = createRoot(document.getElementById('app')!);
cleanup.add(() => root.unmount());
// Synchronous, so everything is mounted before the first event can arrive.
flushSync(() =>
  root.render(
    <StrictMode>
      <App store={store} {...memory} />
    </StrictMode>
  )
);

let revealed = false;
function revealWindowOnce(): void {
  if (revealed) return;
  revealed = true;
  void csp.showWindowNoActivate().catch((err) => {
    console.warn('show_window_no_activate failed:', err);
  });
}

async function init(): Promise<void> {
  const revealFallback = window.setTimeout(revealWindowOnce, 400);

  const unlistenSettings = await subscribeThenFetch({
    label: 'app settings',
    subscribe: (cb) => csp.onSettingsChanged(cb),
    fetch: () => csp.getSettings(),
    apply: (next) => {
      applyTheme(next.theme);
      actions.applyAppSettings(next);
    },
  });
  if (unlistenSettings) cleanup.add(unlistenSettings);

  await actions.loadSavedPresets();

  const unlistenStatus = await subscribeThenFetch({
    label: 'CSP status',
    subscribe: (cb) => csp.onStatusChanged(cb),
    fetch: () => csp.getStatus(),
    apply: actions.receiveCspStatus,
  });
  if (unlistenStatus) cleanup.add(unlistenStatus);
  cleanup.add(await csp.onSetBaseColor(actions.receiveBaseColor));
  cleanup.add(await csp.onColorChanged(actions.receiveCspColor));
  cleanup.add(await csp.onPickerPrefsSync(actions.receivePickerPrefs));
  cleanup.add(await csp.onPickerColorSync(actions.receivePopupColor));

  // The hidden window gets no animation frames, so paint what changed before revealing it.
  paintNow();
  window.clearTimeout(revealFallback);
  revealWindowOnce();
}

void init();
