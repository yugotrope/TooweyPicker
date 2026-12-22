# Manual tests

The automated checks cannot see windows, input hooks, the tray, pens or a live Clip Studio Paint (CSP) session. Go through this list before each release, with the installed app and CSP running. Copy it into an issue or a note and tick it there, so that this file stays unticked.

To test a development build, quit any installed copy first and then start `bun run tauri dev`. While another copy runs, a second launch only shows the existing window.

## Before you start

- [ ] `cargo audit` and `bun audit` report no known vulnerability that affects the app. `cargo audit` needs `cargo install cargo-audit` once.
- [ ] `bun run licenses` changes nothing in `public/licenses/THIRD-PARTY.txt`.

## Installers

- [ ] The `.exe` and the `.msi` both install on a PC or virtual machine without TooweyPicker, and the app starts.
- [ ] In the installed app, **Head** shows the detailed head with ears, eyes and lips, not the simple blocky one.
- [ ] The installed app has a `licenses` folder and `LICENSE.txt` next to it.
- [ ] Installing over the previous version keeps the settings, presets and connection.
- [ ] Uninstalling removes the app. In the `.exe` version, **Delete the application data** also removes the settings.
- [ ] The taskbar, tray, Alt+Tab and installer show the app icon. Windows may cache an old one.

## Window

- [ ] **Tray**: left click, Show, Settings and Quit work. Showing the window does not take focus from CSP. A second launch shows the existing window.
- [ ] **Auto-hide**: close CSP and recover the window from the tray. Minimize, then focus CSP: the window stays minimized. Turn auto-hide off while the window is hidden: it returns.
- [ ] **Title bar**: dragging by the mark, the name and the empty space works in the main and Settings windows. Minimize and close work.

## Connection

- [ ] **States**: the title bar goes from Scan QR through Scanning and Connecting to Connected. Clicking Connected opens Settings and does not disconnect.
- [ ] **Double click**: double-clicking Scan QR keeps the connection.
- [ ] **Restart**: with Companion Mode still open, restarting TooweyPicker connects again without a scan.

## Color

- [ ] **Send while dragging off**: dragging in the popup sends to CSP only on release. The switch in the main window matches Settings.
- [ ] **Black edge**: drag along the black edge of the square in CSP, then in TooweyPicker. The marker in the other app follows to the same place.
- [ ] **Base at black**: select Base and drag its color to black. Base stays selected.
- [ ] **Hex field**: Enter and Escape return focus to CSP. Clicking a third app keeps that app in front.

## Popup and shortcuts

- [ ] **Opening**: Alt+click, right-click and the `I` tool open it, including where it last appeared. Both shortcuts work, including Alt+B with the popup disabled.
- [ ] **Sizes**: at every size and at your display scaling, nothing is cut off and nothing flashes on opening.
- [ ] **Recording**: in Settings, start recording a shortcut and close the window. Open it again: nothing is recording, and the old shortcut still works.

## Pen and model

- [ ] **Pen**: palette, wheel, value scale and slider drags work with a pen, and brush shortcuts still work in CSP afterward.
- [ ] **Import**: drop a `.glb` from Explorer onto the viewport.
- [ ] **Copy**: click Copy and paste the model on a large canvas in CSP. The image is sharp.
