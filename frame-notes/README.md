# Frame Notes

Watch a film or clip, click on any frame, and leave a note on that exact spot. The notes are saved next to the film for Claude Code to read, fix and tick off. Because the notes give the frame, the spot and a snapshot, you no longer have to describe a problem in chat ("at about 2:14 the caption is too low").

It is a Windows program with its own window. It runs on your own computer only. Nothing is uploaded.

## What you need

- **Windows 10 or 11** (64-bit). Nothing else to install: no browser and no Node.js are used.
- **ffmpeg** (version 5.1 or later) is optional but worth having (`winget install Gyan.FFmpeg`). With it, Frame Notes reads each video's exact frame rate (without it, it assumes 30 fps) and can play editing files such as ProRes by making a preview copy.
- H.264 mp4, webm and most m4v play as they are. ProRes, DNxHD, Animation and PNG `.mov` layers need a preview copy: see below.

## Install (Windows)

Download **`Frame-Notes-Setup-<version>.exe`** from the [releases page](https://github.com/cmotdibbler13/claude-apps/releases) (pick the newest one named Frame Notes) and double-click it. It installs for you only (no administrator password), adds a **Frame Notes** shortcut to your Desktop and Start menu, and opens the app.

Windows may show "Windows protected your PC" the first time, because the installer isn't signed. Click **More info**, then **Run anyway**.

Or open **PowerShell** (Start menu, type "PowerShell") and paste this one line, which downloads and runs the newest installer:

```powershell
irm https://raw.githubusercontent.com/cmotdibbler13/claude-apps/main/frame-notes/install.ps1 | iex
```

If you have Frame Notes 1.2 or earlier (the one that opened in Microsoft Edge), installing this replaces it: the same shortcuts now open the program, and the old script files are removed. Your notes are never kept with the program, so they're safe.

## Updates

The version number is at the top right. When a newer version is out, the button next to it turns amber and says **Update to v…**. Click it: Frame Notes downloads the new installer, closes, installs it and opens again. Your notes stay where they are. You can also click **Check for updates** at any time.

## Remove it

Windows **Settings → Apps → Installed apps → Frame Notes → Uninstall**. Your notes stay with your films.

## Use it

- Open the **Frame Notes** shortcut. It opens on the last folder you used. **Open folder…** (top left) switches to another film folder at any time. You can also drop a folder or a video onto the window, or onto the shortcut.
- If you drop something on the window while a note is half typed, Frame Notes asks whether to keep typing or discard the note.
- Close the window when you're done. Nothing is left running.
- **F11** switches full screen on and off.

The dropdown lists every video in the folder and its subfolders (newest first), with how many open notes each has.

| To do this | Do this |
|---|---|
| Leave a note on one spot | Click on the picture. It pauses; type the note and press Enter. |
| Leave a note about the whole frame | Press **N** or click **+ Note on this frame**. |
| Play or pause | Space |
| Step one frame back or forward | ← or → (Shift + arrows for one second) |
| Slow motion | ¼× or ½× |
| Volume | The slider next to the speed buttons. The speaker button or **M** mutes. Your setting is remembered. |
| Jump to a note | Click it in the list, or its marker on the timeline; **[** and **]** go to the previous and next note. |
| Tick a note off | **Done** (it turns green; **Reopen** undoes it). **Hide done** hides finished ones. |

Every change saves straight away ("Saved" at the top of the list).

## ProRes and other editing files

Files made for editing (ProRes, DNxHD, Animation or PNG layers) can't be played as they are. When you open one, Frame Notes offers **Make a preview copy**. Click it and, with ffmpeg installed, it makes an H.264 copy with exactly the same frames and plays that, so frame numbers match the original. A layer with transparency is shown over black.

- Your file isn't changed, and notes are saved against the original file, not the copy.
- The copy is kept in `%LOCALAPPDATA%\FrameNotes\previews`, never next to your film. It is made once per render: render the file again and a new copy is offered.
- Copies you haven't played for 30 days are deleted.

## Where the notes go

In a `review_notes` folder inside the folder you opened:

- **`NOTES.md`**: every note for every video, as a checklist, for people and Claude to read.
- **`<video path>.notes.json`**: the notes for one video (time, frame number, timecode, where on screen, the text, done or open, and an optional reply).
- **`snapshots\`**: a picture of each frame you noted, with a red ring where you clicked.

## For Claude Code

When asked to "go through my frame notes" for a film:

1. Read `review_notes\NOTES.md` and the `.notes.json` files. Look at each snapshot.
2. `x` and `y` are fractions of the picture's width and height, measured from the top left. `null` means the note is about the whole frame. `frame` is counted from 0 at the video's frame rate (`fps`).
3. Fix each open note. Then set its `"status"` to `"done"` and add a short `"reply"` saying what changed, so it shows in the app as "Claude: …". Also set the file's top-level `"updated"` to the current time (ISO format): an open window reloads the notes when its `updated` changes, so it won't overwrite your replies. Rewrite `NOTES.md` to match, or leave it: it is rebuilt the next time the app saves.
4. If a note needs a decision, leave it open and put the question in `"reply"`.

## Mac, Linux and development

There is no installer for Mac or Linux. With [Node.js](https://nodejs.org) 18 or later, download the repository and run this in the `frame-notes` folder; it opens in your default browser:

```
node server.mjs "<folder or video>"
```

Add `--port 4870` or `--no-open` if needed. This way of running it doesn't update itself.

How the program is put together:

- `server.mjs` is the engine: it lists videos, plays them to the page and saves the notes. `public/index.html` is the page.
- `preview.mjs` makes the preview copies with ffmpeg.
- `main.mjs` is the Windows program ([Electron](https://www.electronjs.org)): it runs the engine inside itself and shows the page in its own window. `preload.cjs` is the one link from the page to the program (opening what was dropped on the window).
- `app-update.mjs` fetches updates. A release must be tagged `frame-notes-v<version>` and carry `Frame-Notes-Setup-<version>.exe`.

### Releasing a new version

GitHub builds and publishes it for you (`.github/workflows/frame-notes-release.yml`):

1. Add a `## <version>` section to `CHANGELOG.md` saying what changed. It becomes the release notes.
2. Set `VERSION` and the version in `package.json` (and `package-lock.json`: run `npm install --package-lock-only`) to that number.
3. Push to `main`.

A Windows machine at GitHub then runs the tests, builds the installer, runs the packaged program's self-test and publishes release `frame-notes-v<version>`. If anything fails, nothing is published: fix it and push again, or press **Run workflow** on the repository's Actions page (on `main`). Installed copies offer the update once the release is up.

### Building it yourself

To build the installer on your own Windows PC:

```
npm ci
npm run dist
```

That makes `dist\Frame-Notes-Setup-<version>.exe`. Build from a folder with a short path (for example `C:\fn`): the tools fail on very long paths. Keep `VERSION` and the version in `package.json` the same.

## Tests

- `npm test` checks the engine, the updater and the helpers (Node's built-in test runner).
- `"Frame Notes.exe" --self-test "<folder>" "<output folder>"` checks the program itself. It opens the first video in the folder (making a preview copy first if it needs one), steps a frame, pins a note, turns the volume down and drops another folder on the window, then checks the note, its snapshot and the volume were saved and the dropped folder opened. It writes `result.json` and `window.png` to the output folder and quits. Give it a copy of a folder, because it adds a note; it keeps its settings and preview copies in the output folder.
