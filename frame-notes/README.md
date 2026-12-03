# Frame Notes

Watch a film or clip, click on any frame, and leave a note on that exact spot. The notes are saved next to the film for Claude Code to read, fix and tick off. Because the notes give the frame, the spot and a snapshot, you no longer have to describe a problem in chat ("at about 2:14 the caption is too low").

It is a Windows program with its own window. It runs on your own computer only. Nothing is uploaded.

## What you need

- **Windows 10 or 11** (64-bit). Nothing else to install: no browser and no Node.js are used.
- **ffprobe** (part of ffmpeg) is optional. With it, Frame Notes reads each video's exact frame rate. Without it, it assumes 30 fps.
- Videos must be H.264 mp4, webm or most m4v. ProRes `.mov` layers can't be played, so open an mp4 render instead.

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

- Open the **Frame Notes** shortcut. It opens on the last folder you used. **Open folder…** (top left) switches to another film folder at any time. You can also drop a folder or a video onto the shortcut.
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
| Jump to a note | Click it in the list, or its marker on the timeline; **[** and **]** go to the previous and next note. |
| Tick a note off | **Done** (it turns green; **Reopen** undoes it). **Hide done** hides finished ones. |

Every change saves straight away ("Saved" at the top of the list).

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
- `main.mjs` is the Windows program ([Electron](https://www.electronjs.org)): it runs the engine inside itself and shows the page in its own window.
- `app-update.mjs` fetches updates. A release must be tagged `frame-notes-v<version>` and carry `Frame-Notes-Setup-<version>.exe`.

To build the installer on Windows:

```
npm install
npm run dist
```

That makes `dist\Frame-Notes-Setup-<version>.exe`. Build from a folder with a short path (for example `C:\fn`): the tools fail on very long paths. Keep `VERSION` and the version in `package.json` the same.

## Tests

- `npm test` checks the engine, the updater and the helpers (Node's built-in test runner).
- `"Frame Notes.exe" --self-test "<folder>" "<output folder>"` checks the program itself: it opens the first video in the folder, steps a frame, pins a note and checks the note and its snapshot were saved, then writes `result.json` and `window.png` to the output folder and quits. Give it a copy of a folder, because it adds a note.
