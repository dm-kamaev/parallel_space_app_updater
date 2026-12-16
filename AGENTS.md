# Parallel Space updater

Updates apps installed only in Honor Parallel Space (`user 100`) by temporarily installing the update for `user 0`, then removing the main-space installation while preserving profile data.

## Commands

```bash
npm install
npm test
npm run typecheck
```

Read-only preflight with automatic download:

```bash
./update_parallel.ts PACKAGE
```

Read-only preflight with an existing APK:

```bash
./update_parallel.ts PACKAGE path/to/app.apk
```

Apply an update:

```bash
./update_parallel.ts PACKAGE --apply
./update_parallel.ts PACKAGE path/to/app.apk --apply
```

## Requirements

- Node.js 24 or newer; TypeScript runs directly without a build step.
- `adb`, `aapt`, and `apksigner` available on `PATH`.
- Exactly one authorized Android device connected.
- Target app installed in `user 100` and not installed in `user 0`.

## Project files

- `update_parallel.ts`: CLI, downloads, package validation, installation, cleanup, and data-preservation checks.
- `test_update_parallel.test.ts`: Node built-in test suite.
- `app_links.json`: package-to-APK download registry.
- `apks/`: downloaded APK storage; APK files are git-ignored.

## Download registry

Each entry contains `url` and `apk`. Optional fields:

- `userAgent`: custom HTTP User-Agent required by the CDN.
- `allowUnauthorized`: disables TLS verification for this entry only. Use only when required by the CDN. APK signing-certificate matching remains mandatory.

Omitting the APK argument always downloads a fresh copy. Downloads stream to a temporary file and are renamed only after completion.

## Safety invariants

- Default mode must remain read-only for the phone; only `--apply` may modify it.
- Verify APK package name, signing certificate, version, and required native libraries before installation.
- Never downgrade or erase an existing main-space installation.
- Enable airplane mode during temporary main-space installation when it was initially off, and restore its original state.
- Remove only `user 0` after installation.
- Verify `user 100` remains installed and its data directory/inodes are unchanged.
- Full replacement supports base-only APKs and replacement of `config.arm64_v8a` only when the new APK contains ARM64 libraries. Other split combinations must fail preflight.

Run `npm test` and `npm run typecheck` after changes. Use a real-device preflight without `--apply` to validate downloader or package-parser changes.
