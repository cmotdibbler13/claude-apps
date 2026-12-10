# Frame Notes as a standalone desktop app: design

Date: 3 December 2026. Approved by the user in chat ("Yes, build it").

## Why

Frame Notes 1.2.0 is a Node.js script that opens its page in Microsoft Edge's app mode. The user wants it to
be a real program that is installed like his other apps and does not run through any browser.

## Goals

- `Frame Notes.exe` with its own window, icon and taskbar button. No Edge, no Chrome, no Node.js needed.
- One `Frame-Notes-Setup-<version>.exe` that installs for the current user (no admin), adds Desktop and
  Start menu shortcuts and an entry in Windows' installed apps list with an uninstaller.
- Nothing changes for the person using it: same screen, same keys, notes in the same `review_notes`
  folders in the same format, last folder remembered, a folder or video dropped on the shortcut opens.
- It replaces the script version on the user's PC: one Frame Notes, not two.
- The Update button keeps working, by fetching a new installer.

## Non-goals

- No redesign of the page, no new features.
- No Mac or Linux installer. `node server.mjs "<folder>"` stays for those (it opens in a browser there).
- No code signing.

## Anti-goals

- Losing or reformatting anyone's notes.
- Putting anything on GitHub before the user says so.

## Approaches

1. **Electron (chosen).** Wraps the page and the existing, tested engine almost untouched, carries its own
   display engine, and gives a normal Windows installer. Same toolkit as VoiceStudio and DeepSeek Harness
   on the user's PC. Cost: the installer is about 90 MB.
2. **A light shell on WebView2 (Tauri or similar).** Small download, but it shows the page with Edge's
   engine, which is the dependency the user wants gone, and the engine would need porting or a bundled Node.
3. **A native rewrite (Python/Qt or .NET).** No web engine at all, but the frame-accurate player, pins,
   snapshots and timeline would all be rebuilt for no visible gain and real risk of regressions.

## How it works (Claude's calls)

- `main.mjs` is the Electron main process. It starts `createServer` from `server.mjs` in the same
  process on `127.0.0.1` with a free port and shows `http://127.0.0.1:<port>/` in a `BrowserWindow`.
  The page keeps talking to the engine over that local address, so `public/index.html` and the notes
  code stay as they are.
- The window: no menu bar, remembers its size and position, locked to the local address (other links
  are refused), one copy of the app at a time (a second launch brings the window forward and, if it was
  given a folder or video, switches to it). Closing the window quits the app.
- Open folder uses the Windows folder dialog from Electron instead of the PowerShell picker.
- `createServer` gains an `updater` option (how to check for and apply an update) and a `setRoot`
  handle for switching folder from outside. `node server.mjs "<folder>"` still works and opens in the
  default browser, but that command-line mode no longer updates itself (there is one update path: the
  installer) and no longer has the Edge app window or the window heartbeat. A 1.2 script install that
  updates itself to these files is sent to the install instructions instead of failing silently.
- Updates in the app (`app-update.mjs`): look at the repository's GitHub releases for the newest tag
  `frame-notes-v<version>` that has a `Frame-Notes-Setup-<version>.exe`, download it to the temp folder,
  check its size (and SHA-256 when GitHub gives one), run it silently and quit; the installer reopens
  Frame Notes. With no such release the button says "Up to date".
- Installer: electron-builder, NSIS, one click, per user, into `%LOCALAPPDATA%\Programs\frame-notes`
  (electron-builder names the folder after the package). A small NSIS include removes the 1.2 script
  files from `%LOCALAPPDATA%\Programs\Frame Notes`, and that folder if it is then empty.
- The old launchers (`Frame Notes.vbs`, `Frame Notes.cmd`, `app.cmd`, `Install-Shortcuts.ps1`) are
  deleted from the repository; `pick-folder.ps1` stays for the command-line mode on Windows.
  `install.ps1` becomes "download the newest installer and run it". The icon the old script drew is
  committed as `public/icon.ico`, with the script that draws it in `build/make-icon.ps1`.
- A hidden `--self-test <folder> <out-dir>` switch opens a video, steps a frame, saves a screenshot and
  a small result file, then quits. It is how the packaged app is checked without a person clicking.
- Version 1.3.0. `VERSION` and `package.json` must match (a test checks it).

## Left to the builder

File layout inside `frame-notes/`, exact wording of messages, and the test cases.
