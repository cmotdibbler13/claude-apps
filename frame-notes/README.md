# Frame Notes

Watch a film or clip in your browser, click on any frame, and leave a note on that exact spot. The notes are saved next to the film for Claude Code to read, fix and tick off. Because the notes give the frame, the spot and a snapshot, you no longer have to describe a problem in chat ("at about 2:14 the caption is too low").

It runs on your own computer only. Nothing is uploaded.

## What you need

- **Windows, Mac or Linux** with [Node.js](https://nodejs.org) 18 or later (the LTS version is fine). Nothing else to install.
- **ffprobe** (part of ffmpeg) is optional. With it, Frame Notes reads each video's exact frame rate. Without it, it assumes 30 fps.
- **Chrome or Edge.** Videos must be ones a browser can play: H.264 mp4, webm and most m4v. ProRes `.mov` layers can't be played, so open an mp4 render instead.

## Get it on another computer

1. On this repository's GitHub page, click **Code → Download ZIP**, then unzip it. Or, with git: `git clone https://github.com/cmotdibbler13/claude-apps.git`.
2. The app is the `frame-notes` folder. Copy that folder wherever you like.
3. To update later, download the ZIP again (your notes are kept with your films, not in this folder), or run `git pull`.

## Use it

- **Windows:** double-click `Frame Notes.cmd` and choose a film folder. Or drag a folder or a single video onto `Frame Notes.cmd`.
- **Any system:** `node server.mjs "<folder or video>"`. Optional: `--port 4870` and `--no-open`.

Your browser opens on the page. A black window stays open while you review; close it when you're done.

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
