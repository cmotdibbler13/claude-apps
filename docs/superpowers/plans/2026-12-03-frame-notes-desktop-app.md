# Frame Notes Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Frame Notes as an installed Windows program (`Frame Notes.exe` plus a Setup.exe) that needs no browser and no Node.js.

**Architecture:** An Electron main process (`main.mjs`) starts the existing HTTP engine (`server.mjs`) in-process on `127.0.0.1` and shows its page in a locked-down `BrowserWindow`. Updates come from GitHub release installers (`app-update.mjs`). electron-builder makes a one-click, per-user NSIS installer.

**Tech Stack:** Node 24, Electron 45.6.1, electron-builder 26.18.0, `node --test`. No runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-03-frame-notes-desktop-app-design.md`

## Global Constraints

- All work is in `frame-notes/`. Version `1.3.0` in both `VERSION` and `package.json`.
- Notes format, `review_notes` layout and `%LOCALAPPDATA%\FrameNotes\last-folder.txt` do not change.
- `appId` `com.cmotdibbler13.framenotes`, `productName` `Frame Notes`, installer `Frame-Notes-Setup-${version}.exe`, release tag `frame-notes-v${version}`, repo `cmotdibbler13/claude-apps`.
- The scratch folder's path is too long for Electron's build tools: build in a mirror under the scratchpad (`fn-build`), never in the clone.
- Nothing is pushed or released to GitHub in this plan.
- No em dashes in user-facing copy; plain British English.

## Review Focus

1. Remembered folder is gone (drive unplugged): the app opens on the welcome screen. Pinned by `resolveTarget` returning `null` (Task 2) and the self-test with no folder (Task 4).
2. Saved window position is on a monitor that is no longer there: the window opens on a visible screen. Pinned by `visibleBounds` tests (Task 2).
3. Update download is cut short or tampered with: nothing is run, no file is left. Pinned by `downloadInstaller` tests (Task 3).
4. No internet or GitHub rate limit on the update check: the button says it couldn't reach GitHub and the app keeps working. Pinned by `installerUpdater().check` test with a failing fetch (Task 3).
5. Frame Notes is already open and a video is dropped on the shortcut: the open window switches to it. Pinned by the `setRoot` server test (Task 1) and `targetFromArgv` tests with Chromium's extra switches (Task 2).

---

### Task 1: Engine takes its updater and folder from outside

**Files:** Modify `server.mjs`, `updater.mjs`, `public/index.html`, `tests/server.test.mjs`.

**Interfaces (produces):**
- `createServer(root, { pickFolder, onFolder, updater, app })` returns the `http.Server` with two extra methods: `setRoot(dir: string): void`, `getRoot(): string | null`.
- `updater`: `{ check(): Promise<{ local, remote?, newer?, error? }>, apply(): Promise<{ updated: boolean, version: string }> } | null`. `null` (the default) means no updates: `/api/version` answers `{ local }`, `/api/update` answers 404.
- `/api/info` adds `updates: boolean` and `app: boolean`.
- Exports from `server.mjs`: `STORE`, `lastFolder()`, `rememberFolder(dir)`.
- Removed: `onSeen`, `onBye`, `onUpdated`, `/api/ping`, `/api/bye`, `findAppBrowser`, `afterUpdate`, the Edge spawn, exit code 3. `updater.mjs` keeps only `REPO`, `isNewer`, `localVersion`.

- [ ] Tests first: `/api/version` and `/api/update` go through an injected `updater`; a cross-site `POST /api/update` is still 403; with no updater `/api/info.updates` is `false` and `/api/update` is 404; `setRoot` changes what `/api/videos` lists; the old goodbye assertions go.
- [ ] Run `npm test`: the new tests fail.
- [ ] Change `server.mjs` and `updater.mjs`. CLI `main()`: `--app` (only the 1.2 launcher passes it) opens `https://github.com/cmotdibbler13/claude-apps/tree/main/frame-notes#install-windows` in the default browser and exits 0.
- [ ] Page: drop the ping and beacon; hide `#upd` when `info.updates` is false; on a successful update show "Installing version X. Frame Notes will close and reopen by itself." with no polling; say "Frame Notes can't play this file" instead of "The browser".
- [ ] `npm test` passes.

### Task 2: Small pure helpers

**Files:** Create `app-helpers.mjs`, `tests/app-helpers.test.mjs`.

**Interfaces (produces):**
- `targetFromArgv(args: string[]): string | null`: first argument that is not blank and does not start with `-`, with surrounding quotes removed.
- `resolveTarget(p: string, cwd?: string): Promise<{ root: string, first: string } | null>`: a folder gives `{ root: folder, first: "" }`, a file gives its folder and file name, anything missing gives `null`.
- `visibleBounds(saved, workAreas: {x,y,width,height}[], fallback: {width,height}): {x?,y?,width,height}`: `saved` if at least 100 x 100 px of it lies inside one work area, else `fallback` size (no position, so Electron centres it), shrunk to fit the first work area.

- [ ] Tests, fail, implement, pass. `server.mjs` CLI uses `resolveTarget`.

### Task 3: Updates from installer releases

**Files:** Create `app-update.mjs`, `tests/app-update.test.mjs`.

**Interfaces (produces):**
- `pickRelease(releases: object[], current: string): { version, url, size, sha256: string | null } | null`: newest non-draft, non-prerelease release tagged `frame-notes-v<version>` that has an asset named `Frame-Notes-Setup-<version>.exe` and is newer than `current`.
- `latestRelease(current, fetchImpl = fetch)`: reads `https://api.github.com/repos/cmotdibbler13/claude-apps/releases?per_page=50`.
- `downloadInstaller(rel, dir, fetchImpl = fetch): Promise<string>`: refuses a `url` that does not start with `https://github.com/cmotdibbler13/claude-apps/releases/download/`; writes to `dir`; throws and deletes the file if the size or SHA-256 is wrong.
- `installerUpdater({ current, tmpDir, run, quit, fetchImpl }): { check, apply }` for `createServer`. `apply` downloads, calls `run(file, ["--updated", "/S", "--force-run"])`, then `quit()`.

- [ ] Tests (including a version test: `VERSION` equals `package.json` version), fail, implement, pass.

### Task 4: The app shell

**Files:** Create `main.mjs`, `public/icon.ico`, `build/make-icon.ps1`. Modify `package.json`, `VERSION`, `.gitignore`.

- [ ] `package.json`: version, `"main": "main.mjs"`, scripts `start` (`electron .`), `test`, `dist` (`electron-builder --win nsis --x64`), devDependencies pinned to the versions above, and the `build` block from Global Constraints (`files`: the five `.mjs` files, `public/**`, `VERSION`; `win.icon` `public/icon.ico`; `nsis`: `oneClick` true, `perMachine` false, `createDesktopShortcut` "always", `shortcutName` "Frame Notes", `include` `build/installer.nsh`).
- [ ] `main.mjs`: single-instance lock; engine on port 0; window 1600 x 960 by default, minimum 900 x 600, background `#111214`, no menu, size and position saved to `window.json` in `userData`; `contextIsolation`, `sandbox`, no node integration; navigation off the local address and new windows are refused; all permission requests denied; F11 full screen; native folder dialog; second launch focuses the window and switches folder; removes the old `%LOCALAPPDATA%\FrameNotes\window` profile.
- [ ] `--self-test <folder> <out-dir>`: opens the first video, steps one frame, clicks the middle of the picture, types a note and presses Enter, then writes `result.json` (`{ ok, version, videos, videoWidth, frame, notes, snapshotSaved, error }`) and `window.png`, and exits 0 if `ok` else 1.
- [ ] Verify: in the build mirror, `npm install` then `npx electron . --self-test <clips> <out>` exits 0 on a folder holding an ffmpeg `testsrc` H.264 mp4; look at `window.png`.

### Task 5: The installer

**Files:** Create `build/installer.nsh`.

- [ ] `installer.nsh`: a `customInstall` macro that deletes the 1.2 script files from `$INSTDIR` (`Frame Notes.vbs`, `Frame Notes.cmd`, `app.cmd`, `server.mjs`, `updater.mjs`, `package.json`, `VERSION`, `README.md`, `install.ps1`, `Install-Shortcuts.ps1`, `pick-folder.ps1`, `frame-notes.ico`, `.setup-done`, `.gitattributes`, `.gitignore`, and the `public` and `tests` folders).
- [ ] Verify: `npm run dist` makes `dist/Frame-Notes-Setup-1.3.0.exe`; the unpacked `dist/win-unpacked/Frame Notes.exe --self-test ...` exits 0.

### Task 6: Launchers out, docs in

**Files:** Delete `Frame Notes.vbs`, `Frame Notes.cmd`, `app.cmd`, `Install-Shortcuts.ps1`. Rewrite `install.ps1`. Modify `README.md`, `.gitattributes`, root `README.md`.

- [ ] `install.ps1`: find the newest `frame-notes-v` release with a Setup asset, download it to the temp folder, run it.
- [ ] README: what you need (Windows 10 or 11, nothing else), install, updates, uninstall (Windows Settings, Installed apps), the command-line mode for Mac and Linux, building (`npm install`, `npm run dist`), tests.

### Task 7: Replace the copy on the user's PC

- [ ] Run the new installer silently over `%LOCALAPPDATA%\Programs\Frame Notes`.
- [ ] Verify: no script files left in the folder; Desktop and Start menu shortcuts point at `Frame Notes.exe`; an uninstall entry exists; the installed exe passes `--self-test`; the app opens normally on the last folder; no `node` or `msedge` process belongs to it.
