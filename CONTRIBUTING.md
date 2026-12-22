# Contributing

Thank you for helping with TooweyPicker. Bug reports, ideas, documentation and code are all welcome.

- Found a bug or have an idea? [Open an issue](https://github.com/yugotrope/TooweyPicker/issues/new/choose).
- Found a security problem? Do not open an issue. Follow [SECURITY.md](SECURITY.md).
- Planning a larger change? Open an issue first, so that we can agree on it before you spend time on it.

Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Set up

The app runs only on Windows 10 and 11. You need:

1. **Microsoft C++ Build Tools**: run the [installer](https://visualstudio.microsoft.com/visual-cpp-build-tools/) and select **Desktop development with C++**.
2. **Rust**: install it with [rustup](https://rustup.rs) and keep the default MSVC toolchain. If you already have it, run `rustup update`.
3. **[Node.js](https://nodejs.org) 24**, which runs Vite and the tests.
4. **[Bun](https://bun.sh) 1.5.0**, which installs the packages and runs the scripts.
5. **WebView2**, which Windows 11 already has. On Windows 10, install the [Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) if it is missing.

Then get the code and its packages:

```powershell
git clone https://github.com/yugotrope/TooweyPicker.git
cd TooweyPicker
bun install
```

`CLAUDE.md` is a symbolic link. If Git checks it out as a small text file, that is fine. Do not commit a change to it.

## Run it

```powershell
bun run tauri dev
```

> [!WARNING]
> This runs the real app. It installs global mouse and keyboard hooks, so Windows passes every click and key press on your PC through the code you are working on. Do not stop in a debugger inside a hook: input on the whole PC slows down. Quit the app when you are done.

Quit any installed copy of TooweyPicker first. Otherwise the new one only shows the existing window.

To work on the interface alone, run `bun run dev` and open `http://localhost:1420`. This preview has no hooks and no connection to Clip Studio Paint.

## Make a change

1. Fork the repository and create a branch from `main`.
2. Read [AGENTS.md](AGENTS.md). It explains the architecture and the rules that keep the app fast and keep focus in Clip Studio Paint. If your change makes any of it untrue, update it too.
3. Make the change. Keep each pull request to one topic.
4. Add a test for new logic, especially in the hooks, the connection, the settings or the color math.
5. Run the checks:

   ```powershell
   bun run lint
   bun run test
   bun run build
   cargo test --manifest-path src-tauri/Cargo.toml
   cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
   ```

   Run `bun run build` before the two `cargo` commands, because they need its output. Use `bun run test`, not `bun test`.
6. The checks cannot see windows, hooks, pens or Clip Studio Paint. If you changed any of these, go through the matching part of [docs/TESTING.md](docs/TESTING.md) and say in the pull request what you tested.
7. If you added, removed or updated a dependency, run `bun run licenses` and commit the result.
8. Open the pull request.

## License of contributions

TooweyPicker is under the [MIT License](LICENSE). By contributing, you agree that your contribution is under the same license, and you confirm that you have the right to give it. If you add something made by someone else, name its source and license in the pull request.

## Release (maintainer)

1. Set the same version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`. Run `cargo check --manifest-path src-tauri/Cargo.toml` to update `src-tauri/Cargo.lock`, and `node scripts/check-version.mjs` to compare all four.
2. Run `bun run licenses`, and describe the changes in `CHANGELOG.md`. That text becomes the top of the release page, so write it for users.
3. Merge this to `main`, then go through [docs/TESTING.md](docs/TESTING.md).
4. Push a tag with the same version, such as `v1.0.0`. The Release workflow builds the installers and creates a draft release with the text from `CHANGELOG.md` and a list of the merged pull requests. The labels `enhancement` and `bug` sort that list.
5. Download the installers from the draft and try them. Read the text once more, then publish the draft.

If you run the workflow again for the same tag, delete the old draft first. Publish only installers made by the workflow. Ones built on your own PC contain folder names from it, such as your Windows user name.
