# Parallel Space App Updater

Updates apps installed only in a secondary space (Honor Parallel Space uses `user 100`; Work Profile, Private Space, or another Android user work the same way — the space is always chosen explicitly with `--user N`) by temporarily installing the update for `user 0`, then removing the main-space installation while preserving profile data.

## Commands

```bash
npm install
make typecheck
make lint
make test
make ci      # typecheck + lint + test, same as the GitHub Actions workflow
```

Run the desktop app (builds the core, opens an Electron window):

```bash
make app
```

Build installers into `release/` (AppImage on Linux, dmg on macOS, NSIS on Windows):

```bash
make dist
make dist-mac    # run on macOS
make dist-win    # run on Windows
```

Pushing a tag `v*` runs `.github/workflows/release.yml`, which builds all three installers on native runners and attaches them to a GitHub Release (it seeds an empty `registry.json`, since the real one is git-ignored); the workflow can also be started from the Actions button, which builds artifacts without publishing.

All `package.json` scripts (`npm test`, `npm run typecheck`, `npm run app`, `npm run dist`, …) are thin wrappers over these `make` targets.

`make install` symlinks `parallel_space_app_updater` into `~/.local/bin` (must be on `PATH`); it behaves exactly like `./src/cli/main.ts` in the examples below.

Read-only preflight with automatic download:

```bash
./src/cli/main.ts --user N PACKAGE
```

Read-only preflight with an existing APK:

```bash
./src/cli/main.ts --user N PACKAGE path/to/app.apk
```

Read-only preflight with only an APK (PACKAGE is read from the APK via `aapt`):

```bash
./src/cli/main.ts --user N path/to/app.apk
```

Apply an update:

```bash
./src/cli/main.ts --user N PACKAGE --apply
./src/cli/main.ts --user N PACKAGE path/to/app.apk --apply
```

`--registry PATH` reads the download registry from another file (used by the desktop app so downloads land in a writable directory).

`--identify URL DEST [--user-agent UA] [--insecure]` downloads URL to DEST and prints `{"packageName": …}` as the last stdout line (used by the desktop app to fill a new registry entry's App ID). `--identify APK` skips the download and reads the package name from an already-downloaded file.

`--device-info` prints connected phone info (state, serial, manufacturer, model, Android version) as one JSON object; `{"error": …}` on failure.

`--users` prints the device user list as `[{"id": …, "name": …}, …]` (used by the desktop app's Space select); `{"error": …}` on failure.

`--user N` is required for preflight and update runs: it names the secondary space to update, which must have the app installed.

`--lang en|ru` selects the output language (English by default). Messages live in `src/core/i18n.ts`; the desktop app passes `--lang` matching its language select, and `logClass` recognizes both languages' prefixes.

## Verifying the GUI

Launch the app with a CDP port, then drive and assert on the real page instead of trusting the source:

```bash
npx electron . --no-sandbox --remote-debugging-port=9222 &
curl -s http://127.0.0.1:9222/json/list   # take the page's webSocketDebuggerUrl
```

Send `Runtime.evaluate` over that WebSocket (Node 24 has a global `WebSocket`) to read DOM state, click buttons, and read `#log`/`#status` after a run. Example assertions: `#package-name` does not exist, the Package select offers one option per registry entry (no `＋ New package…` entry) and the `＋` button next to it opens the editor with an empty App ID, `#space` offers one option per secondary user from `--users` (no `Auto`) with Check/Update disabled until a space is picked, and a preflight against a real package logs `Checks passed: <id> version <n> -> <n>` (`Проверки пройдены: …` when the GUI language is Russian). Screenshots for visual checks: `gst-launch-1.0 ximagesrc xid=$(printf 0x%x $W) num-buffers=1 ! videoconvert ! pngenc ! filesink location=shot.png` (window id from `xdotool search --name`).

GUI changes must be verified this way (build first: `make build`); `make typecheck` does not cover runtime DOM wiring.

## Desktop app

`src/desktop/` is a thin Electron shell around the same CLI: it spawns the compiled core (`dist/cli/main.js` via `ELECTRON_RUN_AS_NODE`) and streams its output into a log pane. The core and the desktop shell are compiled by `make build` (`tsc -p tsconfig.build.json` and `tsc -p tsconfig.desktop.json`).

- The GUI copies `registry.json` into the Electron user-data directory on first run and passes `--registry` pointing at it; downloaded APKs then land in `<user-data>/apks/`.
- The `RU | EN` language select (top right) switches the interface language — labels, statuses, `confirm()` dialogs and main-process errors, all keyed in `src/desktop/i18n.ts` (`data-i18n`/`data-i18n-ph`/`data-i18n-title` attributes in `index.html`). The choice persists in `<userData>/settings.json` and defaults to `app.getLocale()`; the log pane shows the core CLI output in the same language (the GUI passes `--lang` to its CLI child) and `logClass` matches both languages' prefixes.
- The `Space` select is filled from the core's `--users` (retried every 5 s until the device answers); Check/Update stay disabled until a space is picked, and the pick passes `--user N` to the run. A device with no secondary space shows `No secondary space found on device`.
- The registry editor (`Edit packages`) takes an App ID — that is the registry key. It is read-only while an existing entry is shown (the key cannot be renamed, only removed and recreated with the `＋` button).
- The `＋` button right of the Package select opens the editor for a new entry (App ID empty and read-only) and clears the select; Check and Update stay disabled until it is saved or another package is selected. The editor has one source field holding either a `Download URL` or an APK path (the `Browse…` button fills it); Save classifies the value with `new URL()` — an http(s) URL goes to the existing `{url, …}` payload, anything else to `{apkPath}` — and for a file it reads the id without downloading and stores only `apk`, so runs use that file as-is until a URL is added.
- The editor has no Storage path field: for URL sources `Save` derives the registry `apk` value from the Download URL filename as `apks/<name>.apk` (`src/desktop/storage.ts`); a picked APK is copied into `<userData>/apks/` on Save and stored as `apks/<name>.apk`, so the original can be moved or deleted afterwards.
- Before spawning, the GUI prepends `ANDROID_HOME`/`ANDROID_SDK_ROOT` (or `~/Android/Sdk`, `~/Library/Android/sdk`) `platform-tools` and latest `build-tools` plus `/opt/homebrew/bin` and `/usr/local/bin` to `PATH`, because double-clicked apps do not inherit a shell's `PATH`.
- Installers are unsigned: macOS Gatekeeper blocks them until right-click → Open (or `xattr -d com.apple.quarantine <app>`), Windows SmartScreen warns. `npm run dist:mac` must run on macOS, `dist:win` on Windows (or Linux with wine).

## Requirements

- Node.js 24 or newer; TypeScript runs directly without a build step.
- `adb`, `aapt`, and `apksigner` available on `PATH`.
- Exactly one authorized Android device connected.
- Target app installed in the secondary (parallel) space named by `--user N` and not installed in `user 0`.

## Project files

- `src/cli/main.ts`: CLI entry (argument parsing and default registry path).
- `src/core/`: layered core — `core.ts` (pure parsing/validation), `exec.ts` (process runner), `adb.ts` and `apk.ts` (device/APK adapters), `download.ts` (registry and HTTPS downloads), `update.ts` (orchestration), `i18n.ts` (en/ru message dictionaries).
- `test/test_main.cli.test.ts`, `test/test_i18n.test.ts`: Node built-in test suite.
- `registry.json`: package-to-APK download registry; git-ignored, keep a local copy (the GUI's first-run seed and `electron-builder.yml` need it).
- `apks/`: downloaded APK storage; APK files are git-ignored.
- `Makefile`: all build, test, run, and package commands.
- `src/desktop/`: Electron app (`main.ts`, `preload.cts`, `index.html`, `renderer.ts`), TypeScript compiled in place to `main.js`/`preload.cjs`/`renderer.js` by `make build`, no bundler; the emitted files are git-ignored.
- `electron-builder.yml`: installer targets; output goes to `release/`.
- `tsconfig.build.json`: emits the core to `dist/` for the packaged app.
- `dist/`, `release/`: build outputs, git-ignored.

## Download registry

The file is a versioned envelope: a top-level `version` (currently `1`) and a `packages` object keyed by package name. An unknown or missing `version` fails the download.

Each package entry contains `apk` and, unless it was added from an already-downloaded file, `url`. Entries without `url` are used in place and never re-downloaded. Optional fields:

- `userAgent`: custom HTTP User-Agent for the CDN. When omitted, downloads send `DEFAULT_USER_AGENT` from `src/core/download.ts` (the mobile Chrome UA from the `ru.vtb.invest` entry).
- `allowUnauthorized`: disables TLS verification for this entry only. Needed because some CDNs (Sber, VTB) use certificates issued under the Минцифры (Russian Ministry of Digital Development) roots, which are not in the global trust store, so Node rejects the chain outside Russia. APK signing-certificate matching remains mandatory.

Omitting the APK argument downloads a fresh copy when the entry has a `url`; entries without `url` use the registered file as-is. Downloads stream to a temporary file and are renamed only after completion. Progress is logged to stdout in 10% steps, or every 10 MB when the server sends no Content-Length.

## Safety invariants

- Default mode must remain read-only for the phone; only `--apply` may modify it.
- Verify APK package name, signing certificate, version, and required native libraries before installation.
- Never downgrade or erase an existing main-space installation.
- Enable airplane mode during temporary main-space installation when it was initially off, and restore its original state.
- Remove only `user 0` after installation.
- Verify the parallel-space user remains installed and its data directory/inodes are unchanged.
- Full replacement supports base-only APKs and replacement of `config.arm64_v8a` only when the new APK contains ARM64 libraries. Other split combinations must fail preflight.
- Fresh installs into the space are not supported: e.g. Honor MagicOS blocks adb (a hard-coded `isParallelSpace` check in the install shell command and a `no_debugging_features` restriction on the space user); add apps via the platform's own UI (Parallel Space, Work Profile provisioning, Private Space), this tool maintains their updates.

Run `npm test` and `npm run typecheck` after changes. Use a real-device preflight without `--apply` to validate downloader or package-parser changes.
