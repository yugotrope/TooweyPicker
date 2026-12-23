# AGENTS.md

Living architecture and engineering guide for **TooweyPicker**. Read it before making changes, and update it in the same change that makes any of it untrue. `CLAUDE.md` is a symlink to this file and `GEMINI.md` imports it, so edit only here. Creating the symlink on Windows needs Developer Mode and `core.symlinks=true`; without them git checks out `CLAUDE.md` as a text file containing only `AGENTS.md`.

## Project

**TooweyPicker**: a low-latency, **non-focus-stealing** Windows overlay color picker for **Clip Studio Paint** (CSP). It combines a real-time 3D lit reference viewport, an OKLab value-locked picker, a cursor popup, and direct CSP Companion Mode sync over TCP.

- Bundle id: `com.toowey.picker`
- Stack: Tauri 2 + Rust backend, Vite + TypeScript + Three.js (WebGL2) + Tailwind CSS 4 frontend. The UI is React 19 + Zustand + Immer. The color wheel, the Luma Palette and the viewport draw on a canvas and are class widgets that React mounts
- Platform: Windows 10/11. Non-Windows `cfg` arms are stubs. `bun run dev` gives a browser preview with no backend
- Package manager: **Bun** 1.5.0 (`bun.lock`). Vite and Vitest still run on Node

"CSP" means Clip Studio Paint everywhere in this repo except `tauri.conf.json`, where `csp` is the Content Security Policy.

### Verify before claiming done

```powershell
bun run lint
bun run test
bun run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

Use `bun run test`, not `bun test`: the latter starts Bun's own test runner, which bypasses Vite and fails the stylesheet test.

CI (`.github/workflows/ci.yml`) runs the same five on Windows. A pushed `v*` tag runs them again in `release.yml`, which also checks the four version numbers (`scripts/check-version.mjs`) and drafts a release. Both workflows pin actions to commit SHAs. The Rust steps need MSVC Build Tools (`link.exe`) and an existing `dist/`, because Tauri embeds the frontend at compile time.

`tauri dev` loads the page straight from Vite, without the Content Security Policy, so only a build shows what it blocks.

These checks cannot see Win32, tray, hook or live CSP behavior. For changes there, say what still needs a manual check in `bun run tauri dev` instead of implying it was tested. That command installs global input hooks on the user's machine, so an agent should not start it unasked. `docs/TESTING.md` lists the manual checks.

## Quality bar

Every change is judged against all of these, not just "it works":

- **Focus**: using TooweyPicker never takes OS focus from CSP. Losing it breaks brush shortcuts and pen pressure mid-stroke.
- **Performance**: this runs beside a painting canvas. For each change ask: what does it cost while idle? Does it add work to an input hook or a poll reply? Does it add IPC round trips, redraws or GPU layers? Does it pull in a heavy dependency? Unused features should cost nothing.
- **Correctness**: grayscale and near-black colors, out-of-gamut colors, mixed-DPI monitors, reconnect races, two windows editing the same setting.
- **Security**: least-privilege capabilities, an explicit Content Security Policy, and validation at the Rust boundary. Prefer enums to free-form strings in command arguments.
- **Architecture**: decisions live in small pure functions (functional core). DOM widgets, Tauri commands and Win32 callbacks stay thin (imperative shell).

**A change to a core subsystem needs a test that locks the invariant**: hooks and popup triggers, auto-hide, CSP protocol or worker, settings persistence, color math. If the logic is hard to test, extract the decision into a pure function first, as `decide_auto_hide`, `classify_gesture` and `drop_repeated_requests` do.

## Architecture

### Two-process model

Rust owns the OS: windows, hooks, clipboard, screen capture, files, TCP. The webviews never touch these directly; they call commands registered in `src-tauri/src/lib.rs` through `CspBridgeClient` (`web/src/cspBridge.ts`).

| Window | Entry | Role |
| --- | --- | --- |
| `main` | `web/index.html`, `web/src/windows/main/main.tsx` | Studio Dock: viewport, lights and materials, color tools, presets |
| `popup` | `web/popup.html`, `web/src/windows/popup/main.tsx` | Small picker shown at the cursor |
| `settings` | `web/settings.html`, `web/src/windows/settings/main.tsx` | App settings. The only normal, focusable window; closing hides it |

**Rust (`src-tauri/src/`)**

- `lib.rs`: Tauri setup, `AppState`, command registration
- `win32.rs`: overlay styles, global hooks, auto-hide, `PopupCoordinator`, clipboard image
- `tray.rs`: tray icon (Show, Settings, Quit)
- `settings.rs`: `AppSettings`, tolerant loading, `SettingsStore`
- `storage.rs`: atomic writes, legacy path fallback, presets
- `csp/`: the Companion Mode connection
  - Thin parts: `bridge.rs` (`CspBridge`, and the only code that knows Tauri), `worker.rs` (runs the requests on one thread, status), `link.rs` (sockets, login, the listening thread), `scan.rs` (finds the QR code on the screen), `session.rs` (`csp_session.json`)
  - Shared between threads: `inbox.rs` (everything that wakes the worker), `snapshot.rs` (`CspStatus`, the last color)
  - Pure: `sync.rs` (when to send what, and what a reply means), `wire.rs` (message format), `commands.rs` (what we send), `reading.rs` (colors in replies), `color.rs` (color types, `hsv_for`), `hue_fit.rs` (HSV that keeps a hue), `pairing.rs` (QR address, tokens), `local_hosts.rs` (which addresses may be contacted)

**Frontend (`web/src/`)**

- `state.ts`: `AppState`, defaults, and pure selectors such as `getActiveMaterial`
- `store/`: one store per window, with its state and every action: `appStore.ts` (main), `popupStore.ts` and `settingsWindowStore.ts`. `colorEdit.ts` (what a color edit does in both), `slices.ts` (what each part of the main window paints from), `bindFrame.ts`, `useBindFrame.ts` and `frame.ts` (when it is painted), `useGestureStart.ts` (when the previous color is remembered)
- `windows/<name>/`: `main.tsx` (services, picker memory, Tauri listeners, startup and cleanup) and `App.tsx` (layout). Settings has one component per page, `controls.tsx` (rows bound to one setting), `useHotkeyRecorder.ts` and `previewImages.ts` (the pictures of the wheel and palette choices)
- `features/`: the parts of the main window. `stage/` (model row, slider strip, viewport, target tabs), `picker/` (color panel and its panes), `mixer/` and `presets/`
- `components/`: React controls and icons, `useWidget.ts` (mounts a class widget), `useDrag.ts` (makes an element draggable) and `drag.ts` (drags and slider keys, without React)
- `cspBridge.ts`: typed IPC client, 16 ms color throttling, browser-preview fallbacks
- `settingsStore.ts`: optimistic settings edits that roll back individually on failure
- `cspStatus.ts`: the words for each connection state
- `hotkeys.ts`: which keys and mouse buttons can be a hotkey
- `pickerTabs.ts`: tab rules, such as when value is locked, and the names of what can be edited
- `subscribe.ts`: `subscribeThenFetch`
- `cleanup.ts`: what a window releases when it goes away
- `theme.ts` and `app.css`: the theme switch, and the only stylesheet, with the design tokens
- `color/`: pure math. `conversions.ts`, `oklabSlice.ts` (Luma Palette), `wheelMath.ts` (CSP ring geometry), `valueScale.ts` (value scale and palette picks), `colorMemory.ts` (unquantized slider and wheel values, and what a slider shows), `mixer.ts` (blends the mixer corners), `contrast.ts` (black or white text on a color). `valueEditor.ts` holds what a palette and its value scale share
- `canvas/`: widgets that draw on a canvas: `viewport3d.ts`, `models.ts` (its loaders and built-in meshes), `colorWheel.ts`, `lumaPalette.ts`, and `mount.ts` (adds a widget's markup to its host and takes it back)

`public/brand/` holds the SVG sources for the mark and `src-tauri/icons/`. The mark is a placeholder: the letter T of Schibsted Grotesk at weight 800, as an outline. `icon-16.svg` has a slightly larger T and is used only for the 16 px icon. The tray uses the 32 px icon, which Windows scales. Third-party licenses are in `public/licenses/`. Every build embeds them, and `bundle.resources` also installs them next to the app, where people can open them. `THIRD-PARTY.txt` covers the crates and npm packages: run `bun run licenses` after changing any dependency. The Asaro head is CC BY-SA 4.0: keep its credit in Settings, the README and its license file.

### Focus and window styles

- `main` and `popup` carry `WS_EX_TOPMOST | WS_EX_NOACTIVATE`. `main` also needs `WS_EX_APPWINDOW`, or Windows leaves it off the taskbar.
- Only `#HEX` entry may lift `WS_EX_NOACTIVATE` (`set_allow_activate`). On exit, focus returns to the previous window **only while we are still foreground** (`foreground_to_restore`); otherwise clicking a third app would be overridden.
- After changing extended styles, call `SetWindowPos` with `SWP_FRAMECHANGED`. Windows caches them otherwise.
- Show the overlay without activating it. Never call Tauri's `show()` or `set_focus()` on `main` or `popup`.

### Global hooks

`WH_MOUSE_LL`, `WH_KEYBOARD_LL` and a foreground `SetWinEventHook` share one thread. Every click and key press on the machine waits for these callbacks, and Windows silently removes a hook that is too slow.

- **Never call Tauri window APIs from a hook**, including `WebviewWindow::hwnd()`. They block until the UI thread replies. Use the handles cached by `cache_window_handle`.
- Show and hide `main` from `win32.rs` with `ShowWindowAsync`, so the hook thread never waits and calls stay in order.
- Order checks by cost: atomics and settings first, process lookup (`is_csp_foreground`) last and only when its answer matters.
- Never hold the `PopupInner` lock across a process lookup, because the mouse hook contends for it. Look up unlocked, then recheck the state, as `notify_csp_reply` does.
- Hooks observe input and always pass it on. CSP receives hotkey presses too.

### Cursor popup

`PopupCoordinator` owns popup visibility. Its thread sleeps on a condvar while the popup is hidden and wakes every 30 ms while it is visible.

- A CSP color change opens the popup only during, or within 450 ms after, an eyedropper gesture. Colors picked in CSP's own panels must not.
- Explicit gestures (Alt+click, right-click) open with the cached color if CSP has not replied within 65 ms.
- A hidden window keeps its rectangle. Test `popup_visible` before any hit test, or clicks where the popup last appeared are swallowed.
- Rust sends `popup:open` and shows the window without waiting for the page. The handler must put everything on screen before it returns: `flushSync` for what React renders, then `frame.flush()` for the rest.
- The base color hotkey works even when the popup is disabled.

### Auto-hide and tray

`decide_auto_hide` is the whole policy: leave minimized windows alone, re-show only what auto-hide itself hid, and keep a window the user summoned until CSP is next in front. Turning auto-hide off restores a hidden window.

The tray icon and the single-instance plugin are what make a hidden window reachable, so do not remove either. Single-instance must stay the **first** plugin, so that a second launch exits before it creates windows or hooks. As a result, `tauri dev` only surfaces the existing window if an installed copy is already running.

### CSP connection

Callers post to the `Inbox` and return at once, also from a hook. One worker thread does all network and screen work and sleeps until something arrives or `Sync::next_deadline` passes. Each connection has a listening thread that decodes messages and posts them.

- **`Sync` decides, `Worker` acts.** `Sync` gets the time as an argument and does no IO. Put a new timing or reply rule there, with a test that has explicit times.
- After `Sync::due(now)`, every deadline must lie after `now`, or the worker spins.
- **What we send must round back to the picked RGB** (`hsv_for`). Otherwise CSP's reply looks like a new color, and the picker jumps while the user drags.
- For 100 ms after sending a color, replies can still show an older one, so their colors are ignored. `poll_now` lifts this, because the popup needs CSP's color at once.
- CSP has no command to get the color. It answers with its own when we claim another one, so the claim in `Command::ask_color` must always be wrong: black, or almost black when CSP is black. The JSON is written out by hand because those exact texts are known to work.
- Hue in a gray and saturation in black can change without changing the RGB. `Change::Marker` reports this, but the popup must not take it for a new color.
- Store the status and the last color in `Snapshot` before emitting their events, and emit a color before telling the popup. Windows fetch the state after an event, and the popup opens with the last color.
- **Only addresses from `local_hosts` may be contacted.** A QR code, a pasted address and the saved file are all outside data.
- `Inbox` accepts news only from the open link, so a late message or a lost connection never affects a newer one. It holds a limited amount: the listener waits when the worker is behind.
- Scanning blocks for seconds, and impatient clicks queue up. `drop_repeated_requests` removes them after a connect request ran, or they would drop the new connection. It runs before the result is shown, because what the user asks for after seeing it is new.
- On Windows, `shutdown` does not wake a read that is under way. The listener therefore reads with a time limit and checks whether its link is still open.
- Never put a password, a token or the pasted address in a message or a log.
- A failed reconnect with the saved session is `disconnected`, not `error`, because it also runs at every start.
- Tests run the whole connection through the `App` trait against `FakeCsp` on 127.0.0.1. Take folders from `data_dir` in `tests/fake_csp.rs`: it also hides the real `%APPDATA%`, where a missing session file would otherwise be found, and the test would log in to the real CSP.

### Settings and storage

- Files live in Tauri's `app_data_dir()`: `settings.json`, `presets.json`, `csp_session.json`. Reads fall back to the legacy `%APPDATA%\TooweyPicker`.
- Write through `write_atomic` (temp file, then rename).
- **Send patches, never whole settings objects.** `patch_settings` merges only the given fields under a write lock and emits `settings:changed` under the same lock. A window that sent its full copy would revert another window's edit.
- Loading applies each field separately, so one bad value costs only that field. An unparseable file is copied to `settings.corrupt.json` first.
- "Send while dragging" is the saved `liveSync` setting. With it off, every surface pushes to CSP only on commit (`liveSync || commit`). Wheel and palette choices in `main` and `popup` last for the session only; the saved values are the defaults.
- Labels differ from stored names: Highlight is `spec`, Bounce is `back`, Head is `planar`. Never rename the stored ones.
- Subscribe before fetching initial state (`subscribeThenFetch`). The other order loses any change in between, which once left the status stuck on "Connecting…".

### Color and Value Lock

- **Keep unquantized values.** HSL or HSV re-derived from 8-bit RGB loses hue and saturation near black, white and gray. Sliders, the wheel and the value scale keep what the user dialed in (`HslMemory`, `SvMemory`, `ValueMemory`) for as long as the incoming RGB is the color they produced, and resync on any other color. `main.tsx` creates these memories and passes them down, so no remount resets them.
- `state.hueCache` carries hue through grays, and `state.saturationCache` carries HSV saturation through black. Use `resolveStableHue` and `resolveSaturation` rather than reading them straight from RGB.
- **Value Lock keeps `state.lockedOklabL` fixed.** H and S edits project onto it with `projectToOklabL`; L, R, G, B and hex edits, and colors arriving from outside, move it (`editUpdatesLockedL`).
- **An open tab is not a lock.** `PickerView` holds the tab, the wheel or palette mode shared with the popup, and the Sliders switch; `isValueLocked` derives the lock. Only the Wheel and Luma Palette tabs change the shared mode, so opening Sliders, Mixer or Presets never switches the popup.
- Value on screen is always `lockedOklabL`. In the Full palette with strong color on, the scale moves along luma instead, so its thumb position and number can differ.
- Gamut clamping reduces chroma at constant lightness (`clampOklabToSrgbAtL`). Clamping RGB channels directly shifts the value.
- The hue ring matches CSP: red at 10 o'clock (`CSP_HUE_OFFSET_DEG = -150`), clockwise.

### 3D viewport

- `DEFAULT_CAMERA_DISTANCE` is the start distance and both resets.
- The window has one `Viewport3D`, and so one WebGL context. `Stage` creates it and fills the ref in `App`, which the preset thumbnails, Import and Copy image use. It must stay before the color panel in the tree, so that it is mounted when the thumbnails are drawn.
- `Viewport3D` renders on demand. It draws the **active** material (`getActiveMaterial`), never a fixed slot.
- `state.customModelActive` means an import is on screen, and `builtInModelToShow` decides when to swap back.
- Dispose replaced geometry, except `externalAsaroGroup`, which is cached for reuse.
- `preserveDrawingBuffer: true` is required by pixel sampling and PNG export.
- `models.ts` centers and scales imports in geometry space. The loaders are dynamic imports.
- `dragDropEnabled: false` on the main window is required: Tauri's native drop handler otherwise swallows HTML5 drops on Windows.

## UI and rendering rules

- **Compositing budget**: no `backdrop-filter`, `drop-shadow`, `will-change` or 3D transforms on mounted chrome. Each adds a layer that WebView2 re-composites over the WebGL canvas. Use opaque surfaces. `stylesBudget.test.ts` enforces this on the class names in `web/src/` and on the CSS Tailwind generates from them; the viewport's user-toggled Blur is the exception.
- **No idle work**: no standing `requestAnimationFrame` loop. Endless animations use `steps()` and pause under `html[data-window-inactive]`.
- **Never treat `window.blur` as inactive.** The overlay is unfocused by design while in use. Use `document.visibilityState`.
- **State changes**: event handlers call store actions, and all writes go through `set()`. Immer freezes the state, so widgets must not write to it, and objects the caller still owns are copied in. IPC calls happen in actions, never inside a `set()` recipe.
- **Painting**: `bindFrame(store, select, paint)` repaints once per frame when its slice changes. A slice must hold everything its paint reads, and nothing that changes more often. In the main window, `onTabs` in `slices.ts` makes a slice `null` while its tab is closed. Opening the tab shows the pane at once and paints it in the next frame, before the browser draws either.
- **Slices compare by reference, on purpose.** Near gray and black an edit can leave RGB the same while a slider thumb still has to move, so every edit assigns a new `currentColor`. Never select `r`, `g` and `b` separately or compare colors by value. A view reset assigns a new `modelRotation` for the same reason, and `importCount` tells a second import from the first.
- **Commit** updates the state, sends the color, then calls `frame.flush()` to paint at once. The main window's store gets a `flush` that also makes React render first, so a commit never shows half of a change. Copy image also flushes first. So does a finished import, because a redraw with older state would drop it.
- **React**:
  - Hot values (color, hue, locked value, and anything else a drag changes) go from the store through `useBindFrame` to a ref or a widget. Never put them in `useState` or a `useStore` selector: a drag must cause no React commit. Everything else uses `useStore`.
  - Each DOM property has one owner. If a paint writes it, the JSX leaves it out. Hosts of class widgets have a constant `className` and no React children.
  - Mount class widgets with `useWidget`, called before the `useBindFrame` that paints them. Define `select` functions outside the component. Both hooks use layout effects, so nothing is shown unpainted and unmounting cleans up at once.
  - Hide panes that hold a widget with `hidden`, and make their slice `null` meanwhile. Unmounting would rebuild the widget.
  - Start Tauri listeners in `main.tsx`, never in an effect, and only after the first render, which is synchronous.
  - React listens at the root. Its capture handlers run before listeners on the element itself, such as those of a widget or `useDrag`, and its other handlers after them, or never if one of them stops the event.
  - Components that share a memory (`SliderMemory`, `ValueEditor`) each resolve it before they paint, because they paint in no fixed order. Resolving the same color again changes nothing.
- **Cache invariant layers**: the hue ring, the palette slice, and the blurred sampling snapshot (invalidated only by a 3D render).
- **Styling**: Tailwind utilities in the markup. `app.css` keeps only what utilities express badly, such as range inputs, switches and animations. Write class names out in full, because Tailwind cannot see names built at runtime.
- **Design tokens**: colors, type sizes, radius and motion are in `app.css`; `data-theme` on `<html>` switches the theme. Interface grays have **zero chroma**, so the chrome never tints the color being judged. Show selection by weight, underline or inversion, not hue. Put `tabular-nums` on numeric readouts only, because it also widens spaces.
- **Controls**: real `<button type="button">` elements with labels, inline SVG icons, visible `:focus-visible`, and `touch-action: none` on drag surfaces. Choices use `aria-pressed`, switches use `role="switch"`. Sliders support arrows, Shift+arrows (10 steps), Home and End. Hide elements with the `hidden` attribute.
- **Motion**: use the duration and easing tokens, and respect `prefers-reduced-motion`.
- **Startup**: windows start hidden and are revealed after the first render, with a timeout fallback. The font is one explicit latin `.woff2` subset. The background in each HTML entry repeats the dark `--ground`, so windows never flash white.

## Conventions

- **Comments**: default to none. When needed, one or two lines on *why* (an invariant, a Win32 quirk), never *what*.
- **Tests**: in a sibling `tests/` directory, not beside the source file. Rust modules wire them with `#[cfg(test)] #[path = "tests/<name>.rs"] mod tests;`. Shared frontend fakes are in `web/src/tests/dom.ts` and `web/src/store/tests/fakes.ts`.
- **TypeScript**: strict, with no unused locals or parameters. Handle rejected `invoke` calls wherever failure affects user state, and tell the user when a save fails.
- **Rust**: synchronous commands run on the UI thread. Anything that does disk IO, image decoding or clipboard work is `async` with `spawn_blocking`.
- **Widgets**: every widget has a complete `dispose()`, safe to call twice, that leaves its host as it was. Tie listeners and `mountMarkup` to one `AbortController` signal, and drop async results that arrive later.
- **Listeners**: pass every `UnlistenFn` to the window's `cleanup.add`, or hot reload stacks duplicates. It also releases one that finishes starting after the window went away.

## How to

**Add a command**
1. Write it in `lib.rs` and register it in `generate_handler!`.
2. Add a typed `CspBridgeClient` method with a browser-preview fallback.
3. Use typed arguments (enums, bounded integers) and test the logic behind it.

**Add a setting**
1. Add the field to `AppSettings` and its `Default` in `settings.rs`, and to `AppSettings` and `DEFAULT_SETTINGS` in `cspBridge.ts`. The two sets of defaults must match.
2. Add the control to its page in `windows/settings/`. The rows in `controls.tsx` save only their own field.
3. Apply it where it is used: `applyAppSettings` in `store/appStore.ts` (main) or `store/popupStore.ts` (popup), or `on_settings_saved` (Rust).
4. Extend `src-tauri/src/tests/settings.rs`, and the lists of controls in `web/src/windows/settings/tests/App.test.tsx`.

**Add a Tauri plugin**
1. Add the `Cargo.toml` dependency.
2. Add `.plugin(...)` in `run()`, after single-instance.
3. If the webview calls it, add the narrowest permission to `capabilities/default.json`. Do not restore `core:default`: it exposes tray and menu APIs that the frontend does not need.

## Further reading

If any of these conflict with this file, this file wins.

- `README.md`: features and user setup. Its pictures are in `docs/images/`: crop them so that they show no desktop, file names or personal details
- `CONTRIBUTING.md`: setup, checks, and how to release
- `docs/TESTING.md`: the manual checks before a release
- `public/models/README.md`: the bundled model and how to replace it
