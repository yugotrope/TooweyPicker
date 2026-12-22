<h1 align="center">
  <img src="public/brand/icon.svg" alt="" width="64" valign="middle" /> TooweyPicker
</h1>

<p align="center">
  <a href="https://github.com/yugotrope/TooweyPicker/releases/latest"><img src="https://img.shields.io/github/v/release/yugotrope/TooweyPicker?style=flat&amp;color=08C" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Windows%2010%20%7C%2011-4493F8?style=flat" alt="For Windows 10 and 11" />
</p>

<h2 align="center">See your color in the light before you paint it.</h2>

<p align="center">
  A free, open source color picker for Clip Studio Paint on Windows. It floats above your canvas, shows your color on a lit 3D model, and does not take focus while you pick, so your brush shortcuts and pen pressure keep working.
</p>

<h3 align="center"><a href="https://github.com/yugotrope/TooweyPicker/releases/latest"><ins>Download TooweyPicker</ins></a> &nbsp;·&nbsp; <a href="#connect-to-clip-studio-paint"><ins>Connect it →</ins></a></h3>

<p align="center">
  <img src="docs/images/hero.jpg" alt="TooweyPicker beside a painting in Clip Studio Paint. Both show the same purple gray, one on a lit head and a color wheel, the other on its own color wheel" width="960" />
</p>

## Features

<table>
<tr>
<td width="50%" valign="middle">

### Lit 3D model

See your color in light and shadow before you paint it. Set the material and four lights, turn the model, and click it to pick the color you see. Use the head, a sphere or your own 3D model.

</td>
<td width="50%" align="center">
  <img src="docs/images/model.png" alt="A planar head in purple with a pink rim light, and the colors for the material and each light below it" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Picker at the cursor

Pick a color in Clip Studio Paint and a small picker opens right there. It also opens with a shortcut, and closes with `Esc` or a click outside.

</td>
<td width="50%" align="center">
  <img src="docs/images/popup.png" alt="The small picker with a value scale, a Luma Palette and the hex code of the color" width="297" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Same color in both apps

Colors go both ways. Drag here and Clip Studio Paint follows. Pick there and TooweyPicker follows. Scan one QR code to connect.

</td>
<td width="50%" align="center">
  <img src="docs/images/sliders.png" alt="Sliders for hue, saturation, lightness, red, green and blue, with a switch that sends colors while dragging" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Luma Palette

Every color at one value, side by side. Change the hue without making your painting lighter or darker by accident.

</td>
<td width="50%" align="center">
  <img src="docs/images/luma-palette.png" alt="All colors with the value 53 as one shape, with a value scale beside it" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Mixer

Choose four corner colors and pick from the 64 blends between them.

</td>
<td width="50%" align="center">
  <img src="docs/images/mixer.png" alt="An 8 by 8 grid that blends teal, pink, dark blue and purple" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Presets

Save a material, its lights or both in six slots, and bring them back with a click.

</td>
<td width="50%" align="center">
  <img src="docs/images/presets.png" alt="Six spheres, each showing a saved material and lighting" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Set up your way

Choose how the small picker looks and what opens it, change the shortcuts, and switch between a dark and a light theme. Both are neutral gray, so they do not change how you see color.

</td>
<td width="50%" align="center">
  <img src="docs/images/settings.png" alt="The settings of the small picker: what it opens with, the wheel shape, the palette and the size" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>All features</b></summary>

- **Lit 3D model**
  - **Head** (planar Asaro head), **Sphere**, or your own `.glb`, `.gltf`, `.obj` or `.stl` through **Import** or drag and drop.
  - Tabs under the model choose what to edit: **Base**, **Highlight**, and the **Key**, **Sky**, **Bounce** and **Rim** lights. The sliders above the model follow the choice: **Gloss** for a material, **Intensity** and **Spread** for a light.
  - Drag the sun and rim handles to move those lights. Drag beside the model, right-drag or `Shift`-drag to orbit, or open the 9-way **Angle** pad.
  - Click the model to pick its lit color, with optional **Blur** for smooth shadow and bounce picks.
  - Two materials (**Mat 1** and **Mat 2**) with **Swap mats**. **Copy** puts a picture of the model on the clipboard, ready for `Ctrl+V` in Clip Studio Paint.
- **Color tools**
  - **Wheel**: a hue ring laid out like the one in Clip Studio Paint, with a **Triangle** (HSL) or **Square** (HSV).
  - **Luma Palette (OKLab)**: every color at one perceived value, as **Focused** (the exact shape of the available colors) or **Full** (stretched to the whole square), with a value scale beside it.
  - **Sliders**: H, S, L, R, G and B, also with the keyboard (`Arrow` = 1 step, `Shift+Arrow` = 10 steps, `Home` and `End`). A switch keeps value fixed while hue and saturation change.
  - **Mixer**: an 8×8 blend of four corner colors that you can edit.
  - **Presets**: 6 slots. Click one to load it (**Both**, **Mat** or **Light**). Press **Save** and then a slot to store the current look.
  - An editable `#HEX` field, and a swatch that brings the previous color back.
- **Picker at the cursor**
  - A small picker opens near the cursor after you pick a color in Clip Studio Paint (`Alt`+click, right-click or pen button, and optionally the `I` tool), or with a shortcut (`Alt+C`). It closes on `Esc` or a click outside.
  - Three sizes, and eight positions around the cursor.
  - **Set Base from Clip Studio Paint** (`Alt+B`) gives the model the current Clip Studio Paint color. You can change both shortcuts.
- **Window**
  - Stays on top without taking focus, except while you type in the `#HEX` field.
  - Can hide itself when neither Clip Studio Paint nor TooweyPicker is in front (**Settings > Window**).
  - A tray icon with **Show TooweyPicker**, **Settings** and **Quit**.
  - Dark and light themes in neutral grays only, so the interface does not tint how you see color.

</details>

## Install

You need Windows 10 or 11 (64-bit) and a version of Clip Studio Paint for Windows that has **Companion Mode**.

1. Open the [latest release](https://github.com/yugotrope/TooweyPicker/releases/latest).
2. Download one installer and run it:
   - `TooweyPicker_<version>_x64-setup.exe` installs for your Windows account only and needs no administrator rights. Choose this one if you are not sure.
   - `TooweyPicker_<version>_x64_en-US.msi` installs for everyone on the PC and asks for administrator rights.

> [!NOTE]
> The installers are not signed yet, so Windows cannot show who made them and may warn you. Only continue if you downloaded the file from the releases page of this repository.

<details>
<summary><b>What Windows may show, and how to check your download</b></summary>

- Your browser may say that the file is not commonly downloaded.
- SmartScreen may show "Windows protected your PC". **More info** shows the file name and a **Run anyway** button.
- The `.msi` asks for permission with "Unknown publisher".
- Smart App Control, which is on in some Windows 11 installations, may block the app with no way to continue.

To check that the file arrived unchanged, compare its checksum with `SHA256SUMS.txt` from the same release:

```powershell
Get-FileHash .\TooweyPicker_1.0.0_x64-setup.exe
```

You can also [build it yourself](#development).

</details>

<details>
<summary><b>Update or uninstall</b></summary>

**Update:** TooweyPicker does not look for updates. Download the new version and install it over the old one. Your settings stay. Use the same kind of installer as before.

**Uninstall**

1. Quit TooweyPicker from its tray icon.
2. Open Windows **Settings > Apps > Installed apps**, find TooweyPicker and choose **Uninstall**.

The uninstaller of the `.exe` version can also delete your settings: tick **Delete the application data**. Otherwise, delete these two folders yourself if you want nothing left:

- `%APPDATA%\com.toowey.picker`
- `%LOCALAPPDATA%\com.toowey.picker`

</details>

TooweyPicker shows its windows with Microsoft Edge WebView2, which Windows 11 includes. If it is missing, the installer downloads it from Microsoft.

## Connect to Clip Studio Paint

1. In Clip Studio Paint, click the **Companion Mode** icon. A QR code appears.
2. In TooweyPicker, click **Scan QR** in the title bar. It finds the code on your screen and connects.
3. When the title bar says **Connected**, colors go both ways. Click it again for the connection settings.

If the code cannot be scanned, paste the Companion Mode address in **Settings > Connection**. The next time you start TooweyPicker, it tries to connect by itself.

## What it does on your system

TooweyPicker uses some Windows features that can look alarming, so here is what they are for.

- **Global mouse and keyboard hooks.** While the app runs, Windows tells it about every click and key press on the PC. It needs this to notice its shortcuts and your eyedropper picks while Clip Studio Paint is in front. It compares each key with your two shortcuts and with the tool keys of Clip Studio Paint, and remembers only what it needs for that: which shortcut is held down, whether the eyedropper tool was chosen last, and whether a color pick is in progress. Key presses are never saved or sent anywhere. Every click and key press goes on to the program you are using.
- **The name of the program in front.** The app looks this up to know whether Clip Studio Paint is in front. It is not saved.
- **Screen capture.** Only when you click **Scan QR**. The app takes one picture of each monitor until it finds the code. The pictures stay in memory and are thrown away after the scan.
- **Clipboard.** Only when you click **Copy**, to put the picture of the model there. The app does not read your clipboard.
- **A network connection to Clip Studio Paint.** Companion Mode works over TCP, even on the same PC. TooweyPicker always tries your own PC (`127.0.0.1`) first. If that fails, it tries the addresses in the QR code or in the address you pasted, but only those on your local network. It never connects to an address on the internet. Another device on your own network could still pretend to be Clip Studio Paint, so only use a code that Clip Studio Paint shows you. After a successful connection, it tries the same address again at the next start. It sends the login from the QR code, your picked colors, requests for the current color, and a regular message that keeps the connection open. The connection is not encrypted.
- **Files.** Your settings, presets and the last connection, including its password, are saved as plain text in `%APPDATA%\com.toowey.picker`. The window itself is a web page shown by WebView2, which keeps its own files in `%LOCALAPPDATA%\com.toowey.picker`. Models you import are read but not copied.

It does not start with Windows by itself, and it runs without administrator rights.

## Privacy

TooweyPicker has no account, no ads, no analytics and no update check. It connects only to Clip Studio Paint, as described above. Your colors, models, key presses and settings are not sent to the maintainer or anyone else.

Two Microsoft parts are outside the app's control: the installer downloads WebView2 from Microsoft if your PC does not have it, and WebView2 itself is updated by Microsoft and follows its own privacy terms.

## Development

You need Windows, [Bun](https://bun.sh) 1.5.0, Node.js 24, Rust, and the Microsoft C++ Build Tools. [CONTRIBUTING.md](CONTRIBUTING.md) explains the setup.

```powershell
bun install
bun run tauri dev
```

`tauri dev` runs the real app, including its global mouse and keyboard hooks. To make the installers yourself, run `bun run tauri build`. They end up in `src-tauri/target/release/bundle/`.

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and please follow the [code of conduct](CODE_OF_CONDUCT.md). Report security problems as described in [SECURITY.md](SECURITY.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

The code of TooweyPicker is under the [MIT License](LICENSE).

**The Asaro head model is not under MIT.** `public/models/asaro.glb` is adapted from [Asaro Head](https://cults3d.com/en/3d-model/art/asaro-head) by AgentSCAD and is under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). If you share the model or a changed version of it, you must credit AgentSCAD and use the same license. The [full notice](public/licenses/AsaroHead-CC-BY-SA-4.0.txt) says what was changed.

Other parts with their own licenses:

- [Schibsted Grotesk](public/licenses/SchibstedGrotesk-OFL.txt) typeface, SIL Open Font License 1.1
- [Lucide](public/licenses/Lucide-ISC.txt) icons, ISC License
- [Rust crates and npm packages](public/licenses/THIRD-PARTY.txt) that are built into the app

The installers put all of these texts in the `licenses` folder next to the app.

TooweyPicker is not affiliated with or endorsed by CELSYS, Inc. Clip Studio Paint is a trademark of its owner.
