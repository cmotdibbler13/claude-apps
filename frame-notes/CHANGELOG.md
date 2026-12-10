# Frame Notes: what changed

Each release's notes on GitHub are its section of this file. Add a section before changing `VERSION`.

## 1.3.3

- **A half-typed note is no longer lost** when you drop a folder or video on the window or the shortcut. Frame Notes asks whether to keep typing or discard the note.
- **A video that has been deleted, moved or renamed** now says so and offers **Refresh the list**, instead of offering a preview copy that could never be made.
- Running Frame Notes from the command line also clears preview copies that haven't been played for 30 days.

## 1.3.2

- **Plays ProRes and other editing files.** When a file can't be played as it is (ProRes, DNxHD, Animation or PNG layers), Frame Notes offers **Make a preview copy**. With ffmpeg installed it makes a copy with exactly the same frames and plays that. Transparent layers are shown over black. Your file isn't changed, the copy is kept in Frame Notes' own folder, and notes are saved against the original.
- **Drop a folder or video onto the window** to open it.
- **Volume and mute**, next to the speed buttons. **M** mutes. The setting is remembered.
- **Updating shows a small progress window** instead of the app vanishing for a while.
- Older notes that were saved with a timecode one frame ahead are corrected the next time that folder's notes are saved. Frame numbers were always right.
- The installer an update downloads is deleted afterwards.
- A second click on Update while it is downloading no longer starts a second download.
- A folder picked in the Open folder dialog is ignored if another folder was opened while the dialog was up, so notes can't land in the wrong place.
- The app only answers requests addressed to itself.

## 1.3.1

- The timecode now names the same frame as the frame number. Before, after stepping to a frame it read one frame ahead.

## 1.3.0

- Frame Notes is a standalone Windows program with its own window and installer. It no longer uses Microsoft Edge or needs Node.js.
