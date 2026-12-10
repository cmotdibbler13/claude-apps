# Frame Notes 1.3.2: design and task list

Date: 3 December 2026. Asked for by the user in chat: the 1.3.2 tidy-up group, the usage ideas, and automatic
release builds on GitHub. The user said "the 2 suggestions"; three were listed, so all three are done.
The how is Claude's call throughout.

## Tidy-up

1. **Downloaded installers are cleared.** `cleanDownloads(dir)` in `app-update.mjs` empties the update
   temp folder; the app calls it at start-up. It never throws (a file still in use is left for next time).
2. **Updating shows progress.** The installer is run with `--updated` only (no `/S`, no `--force-run`), so
   electron-builder's small progress banner shows and the app reopens after it.
3. **Timecodes always agree with frame numbers, old notes included.** `frameTimecode(frame, fps)` is the
   one place a timecode is made. Saving a video's notes rewrites each note's `timecode` from its `frame`,
   and `NOTES.md` is written from `frame` too, so one save in a folder corrects the whole checklist.
4. **A folder chosen in the dialog is dropped if the folder changed underneath it** (a video was dropped
   on the shortcut while the dialog was up). Checked in the engine's `/api/open-folder`.
5. **One update at a time.** A second `apply()` while one is running returns the same promise.
6. **The engine only answers its own address.** A request whose `Host` is not `127.0.0.1:<port>` or
   `localhost:<port>` gets 403.

## Ideas

7. **Volume and mute.** A mute button and a slider in the controls row; **M** mutes. The setting is kept
   in `%LOCALAPPDATA%\FrameNotes\settings.json` through `GET`/`POST /api/settings` (the page's own storage
   can't be used: the local address changes every launch). `createServer` takes `settingsFile`.
8. **Drop a folder or video onto the window.** A sandboxed `preload.cjs` gives the page one function,
   `frameNotesApp.openDropped(file)`, which sends the dropped file's path to the main process over IPC.
   The main process checks the sender is its own page, resolves the path and opens it. No new HTTP
   endpoint. In the command-line (browser) mode nothing changes.
9. **Preview copies for files the app can't play (ProRes, DNxHD, Animation, PNG layers).**
   - New `preview.mjs`. When ffprobe reports one of those codecs, or playback fails, the page offers
     **Make a preview copy**. One click runs ffmpeg and shows the percentage, then plays the copy.
   - The copy is H.264/AAC mp4, at most 1920 wide, same frame rate and frame count
     (`-fps_mode passthrough`), a keyframe every 15 frames so stepping stays quick. Transparent layers
     are shown over black (`premultiply`).
   - Copies live in `%LOCALAPPDATA%\FrameNotes\previews`, named by a hash of the file's path, size and
     modified time, so a new render gets a new copy. Copies not used for 30 days are deleted at start-up.
     Nothing is written next to the film, and notes stay against the original file.
   - Engine: `GET /api/preview?video=` gives `{ state: none|working|ready|failed|unavailable, percent,
     error }`; `POST /api/preview?video=` starts it; `/media?path=&preview=1` plays it. `unavailable`
     means ffmpeg isn't installed, and the page says so.
   - `createServer` takes `previews` (the manager); without it, state is always `unavailable`.

## Releases build themselves

10. `.github/workflows/frame-notes-release.yml`: on a push to `main` that changes `frame-notes/VERSION`
    (or run by hand), a Windows runner installs with `npm ci`, runs `npm test`, builds the installer,
    runs the packaged `--self-test` on a small clip kept in `tests/fixtures`, and creates release
    `frame-notes-v<version>` with the installer, unless that release already exists. Release notes are
    that version's section of `frame-notes/CHANGELOG.md` (`build/release-notes.mjs <version>`).
    `package-lock.json` is committed so the build is repeatable.

## Checks

- `npm test` for every engine, updater, preview and helper change, written first.
- `--self-test` grows: volume slider changes the video's volume and is saved; a folder dropped on the
  window (a real drop, sent through Chromium's own drag events) opens; when the first video needs a
  preview it clicks **Make a preview copy** and carries on with the copy.
- Before publishing: packaged self-test on an mp4 folder and on a ProRes folder, and the installer run
  over the open app with `--updated`.
