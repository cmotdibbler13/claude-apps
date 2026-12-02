# Frame Notes

Watch a film or clip in your browser, click on any frame, and leave a note on that exact spot. The notes are saved next to the film for Claude Code to read, fix and tick off. Because the notes give the frame, the spot and a snapshot, you no longer have to describe a problem in chat ("at about 2:14 the caption is too low").

It runs on your own computer only. Nothing is uploaded.

## What you need

- **Windows, Mac or Linux** with [Node.js](https://nodejs.org) 18 or later (the LTS version is fine). Nothing else to install.
- **ffprobe** (part of ffmpeg) is optional. With it, Frame Notes reads each video's exact frame rate. Without it, it assumes 30 fps.
- **Microsoft Edge** (on every Windows 11 PC) or Chrome: Frame Notes opens in its own app window through it. Videos must be ones a browser can play: H.264 mp4, webm and most m4v. ProRes `.mov` layers can't be played, so open an mp4 render instead.

## Install (Windows)

Open **PowerShell** (Start menu, type "PowerShell") and paste this one line:

```powershell
irm https://raw.githubusercontent.com/cmotdibbler13/claude-apps/main/frame-notes/install.ps1 | iex
```

It downloads Frame Notes into `%LOCALAPPDATA%\Programs\Frame Notes` and adds a **Frame Notes** shortcut to your Desktop and Start menu. If Node.js is missing, it offers to install it for you (with winget). Run the same line again at any time to reinstall; your notes are never kept in the app folder, so they're safe.

On a Mac or Linux, download the repository (**Code → Download ZIP**), and run `node server.mjs "<folder>"` in the `frame-notes` folder.

## Updates

The version number is at the top right of the page. When a newer version is on GitHub, the button next to it turns amber and says **Update to v…**. Click it: Frame Notes downloads the new version, restarts itself and reloads the page. Your notes stay where they are. You can also click **Check for updates** at any time.

To remove Frame Notes: run `Install-Shortcuts.ps1 -Remove` in its folder, then delete the folder.

## Use it

- **Windows:** open the **Frame Notes** shortcut. It opens in its own window with its own taskbar button, on the last folder you used. **Open folder…** (top left) switches to another film folder at any time. You can also drop a folder or a video onto the shortcut.
- **Close the window when you're done.** Frame Notes stops by itself a few seconds later; nothing is left running.
- **Any system:** `node server.mjs "<folder or video>"` opens it in your normal browser. Add `--app` for the app window, `--port 4870` or `--no-open` if needed.
- **If something goes wrong:** drag a folder onto `Frame Notes.cmd` in the app folder. That runs it the old way, in your browser with a black window that shows what's happening.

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
3. Fix each open note. Then set its `"status"` to `"done"` and add a short `"reply"` saying what changed, so it shows in the page as "Claude: …". Also set the file's top-level `"updated"` to the current time (ISO format): an open page reloads the notes when its `updated` changes, so it won't overwrite your replies. Rewrite `NOTES.md` to match, or leave it: it is rebuilt the next time the page saves.
4. If a note needs a decision, leave it open and put the question in `"reply"`.

## Tests

`npm test` (Node's built-in test runner; no packages to install).
