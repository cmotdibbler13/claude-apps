# Six Minutes Studio: Claude directs the film

Status: draft for the user's approval (their answers to the builder check are in). Date: 2026-11-28.

## Why
The user wanted Studio to be one place for the whole film, with Claude doing the heavy lifting as it did in chat over 25
films: making two of each piece, picking the better one itself, scoring the voice, and building a first version of
the film. What got built instead is a set of buttons the user presses one at a time, and the film itself is still built in
a separate chat session after Part 2. This design puts Claude back in charge: the user records, approves the script, and
then only steps in at five stops. The 25 films' rules (the skills) become the backbone again.

## What the user gets (approach C, the user's pick)
After the script is approved and the voice is recorded, the user presses **Let Claude make the film**. Studio then runs
the film through these steps by itself, stopping only where marked.

1. **Narration and score.** Claude joins and cleans the narration (as today), writes the music brief, makes **two
   scores in ElevenLabs and two on the PC with ACE-Step**, picks one and mixes it under the voice.
   **Stop 1: the first mix.** The user hears the mix with Claude's reason; the other three scores are a click away (each
   with its own quick mix). The same page shows the most the pictures and on-camera shots could cost in credits.
   Approving the mix approves that ceiling.
2. **Pictures (no stop).** Two takes of every b-roll clip and line drawing, **ComfyUI video on the desktop first**
   (free). Claude looks at stills from each take, against the line it sits under, and keeps the better one with a
   one-line reason. Only when neither ComfyUI take is good enough does it make Higgsfield takes, inside the approved
   ceiling. Blender and animated versions of drawings where the script calls for them, as Studio does today. Sound
   effects: Stable Audio first, ElevenLabs as fallback (the skill's rule).
   **Stop 2: the contact sheet.** Every clip in film order: the chosen take, the runner-up, where it sits in the
   narration and Claude's reason. Per clip the user can swap to the runner-up, or ask for a new take with a note. Then
   approve.
3. **On camera.** Claude makes each on-camera line with **lip sync in ComfyUI first**, Higgsfield as fallback, and
   checks the sync itself (the clip's own audio against the voice, as the Protect and Survive build did).
   **Stop 3: on camera.** The user watches every on-camera shot before anything is built. Per shot: keep, redo with a
   note, or **drop**: a dropped line goes back to voice-over and Claude makes b-roll for it (back through the
   contact sheet for that clip only).
4. **The build on the desktop (no stop).** Studio writes the Part 2 handover (as Approve Part 2 does today) and
   starts **Claude Code on the desktop**, which loads `documentary-explainer-video` and `RESOLVE_FINISH.md` and builds
   the film the way Protect and Survive was built: edit list, the three Remotion layers rendered locally, the mix and
   captions, the Resolve build script copied from the latest film and run through the DaVinci Resolve connector.
   **Stop 4: the first 70 seconds.** Claude Code renders the first 70 s from Resolve; Studio plays it. The user writes
   notes on pauses and feel; they go back to the same Claude Code session, which fixes and renders the 70 s again,
   until the user approves. Then it builds and renders the full film and runs the film checks.
   **Stop 5: the finished film.** Studio plays it with the check results. The user's final notes go back the same way.
5. **The rest of Part 3 (the user: "all parts of the original skill set should be completed").** After the user approves the
   film, the same Claude Code session finishes the skill's Part 3: the thumbnail (with spares), the website still,
   the upload pack, the film's entry in `films_schedule.json` as `draft`, the Remotion source zip and
   `part3_handover.md` with the Shorts plan. Studio shows them on a **Ready to upload** page (thumbnails side by side,
   the title and description, open items such as permissions still awaited). The user still runs the uploader themselves.
   Then, if the user presses **Make the Shorts**, Studio starts a session with the `six-minutes-shorts` skill and the
   handover's opening message, and shows the Shorts when they are done.

At every stop Studio shows what Claude did and why, in plain words. While Claude works, a progress line says which
step it is on and what is waiting.

## Goals
- The user presses one button after recording and only looks, listens and gives notes at the five stops.
- The skills stay the source of the rules: the build follows `documentary-explainer-video` and `RESOLVE_FINISH.md`
  directly, so improving a skill improves the next film without changing Studio.
- Free tools first (ComfyUI, ACE-Step, Stable Audio); credits only inside a ceiling the user has approved.
- Everything Studio already does keeps working: the user can still press any button themselves, at any time.

## Non-goals
- Writing the script or recording the voice (Part 1 and the prompter stay as they are).
- Uploading to YouTube and the end screen: the user runs the uploader; the end screen stays a by-hand step.
- Starting the desktop or Resolve remotely: Studio and Resolve must be open on the desktop for the build.

## Anti-goals
- Credits spent past the ceiling, or a failed paid job re-fired by itself.
- Claude stuck in a loop without telling the user: any step that fails once falls back (ComfyUI to Higgsfield) or stops
  with a plain message and what the user can do.
- Overwriting or deleting the user's files, takes or earlier renders (moved aside, as everywhere in Studio).
- A film that drifts from the channel's look because Studio re-wrote the skills' rules in its own code.

## Approaches
- **A. Studio does everything itself.** One place, no second Claude, but the skills' rules would be copied into
  Studio code and drift, and Studio's one-question-at-a-time Claude can't do the trial-and-fix work a build needs
  (Protect and Survive needed new components, Blender fixes, baked b-roll fixes, a lip-sync offset, five rebuilds).
- **B. Studio is only a screen; one Claude session on the PC does it all.** The skills used as they are, but what
  Studio already does well (takes, the job queue, the desktop lane, credits) is thrown away or duplicated.
- **C. Both (picked).** Studio directs steps 1–3 and the stops, where it already has the tools and the takes, with
  its own Claude judging takes (it can look at pictures). For step 4 it starts Claude Code on the desktop, where
  Resolve and the S: drive are, and that session follows the skills. Cost: Claude Code must be installed and signed in
  on the desktop.

## Details (my calls unless marked)
- **The director** is a new step-runner in Studio that walks a film's state forward: it starts jobs through the
  existing runners and job list (so they show in the tray, survive a restart and go to the desktop from the laptop),
  and records each choice (`chosen`, with Claude's reason) as the user's buttons would. The user can pause it, and anything they
  do by hand wins over what it was about to do. It runs on whichever computer the user pressed the button on; graphics
  jobs go to the desktop as today.
- **Two takes, then pick:** Claude is given 3 stills per take (start, middle, end), the prompt, the narration line
  and the skill's picture rules, and answers `{ pick, reason, good_enough }`. `good_enough: false` on both ComfyUI
  takes is what triggers Higgsfield.
- **Scores:** Claude can't listen, so its pick uses what Studio can measure (length against the film, loudness and
  dynamics under the voice, no vocals) plus the brief. Stop 1 exists so the user's ear decides; all four quick mixes are
  ready so switching is instant.
- **ACE-Step** runs as a ComfyUI workflow on the desktop, set up from Probe with **Set it up** like Animate (the user
  exports the API workflow once). If the user's ACE-Step is a separate app (Pinokio), Studio drives that instead.
- **ComfyUI lip sync** is set up the same way: a workflow with a Load Image (the approved portrait) and a Load Audio
  (the line), any model the user installs. Higgsfield's on-camera clip stays the fallback.
- **The user's on-camera look (the user: Claude suggests, at Stop 1).** Before Stop 1 Claude suggests the outfit and set
  (as Studio's Suggest a look does today) and makes the portraits. Stop 1 shows them beside the mix; the user picks one
  (or asks for another look) and on-camera work starts only from that pick. The portraits' cost is shown on the
  button, like the two ElevenLabs scores.
- **Line drawings in ComfyUI first (the user).** A ComfyUI drawing workflow (text to image), exported once and set up
  from Probe with **Set it up**, like Animate. Two takes per drawing, Claude judges, Higgsfield only when neither
  is good enough.
- **The ceiling** at Stop 1: Higgsfield's own estimate for every clip and on-camera line as if all fell back (two
  takes each). Studio adds up actual spend as it goes and stops with a message before a job would pass it.
- **Starting Claude Code:** Studio runs `claude` on the desktop with the film folder as its working folder and a
  first message like the one Part 2's handover writes today ("Load /documentary-explainer-video, read
  part2_handover.md and RESOLVE_FINISH.md, build the film, stop after the first 70 seconds"). The session writes its
  progress and its results (the 70 s preview, the film, the checks) to `<film>\studio\build\status.json`; Studio shows
  them. The user's notes are sent to the same session (resumed by its id). It is allowed only the film folder, the
  Templates folder and the Resolve connector, and never asks the user a question in its own window: if it needs one, it
  writes it to the status file and Studio shows it.
- **From the laptop:** pressing the button on the laptop is fine; the build is sent to the desktop through the
  existing queue, like a graphics job, and the stops show on both computers.
- **Redos:** a re-recorded line re-runs only what depends on it (the join, the mix, that clip's timing), and Studio
  says which stops need looking at again.
- **Where it shows:** a **Director** panel at the top of the film's Review page: the steps, which one is running, the
  stop waiting for the user, the credits spent against the ceiling.

## Settled after the builder check (my calls)
- **Claude Code on the desktop** runs headless (`claude -p`, JSON output, resumed by session id for notes), started
  by Studio and left running if Studio closes; Studio picks it up again from the status file. Piece 2 starts with a
  Probe row: Claude Code installed, signed in, and the DaVinci Resolve connector available to it. If the connector
  isn't there, the session runs the build script through Resolve Studio's own scripting instead (Resolve Studio
  allows it from outside).
- **B-roll library first** (the skill's rule since 2 Nov): before making a clip, the director looks for a matching
  clip in the shared library. A match shows on the contact sheet as **From the library**, beside a new take only if
  The user asks; the user decides. Library matches lower the ceiling estimate.
- **The ceiling** covers every paid job after Stop 1: Higgsfield fallbacks, ElevenLabs sound-effect fallbacks, new
  b-roll for a dropped line. The two ElevenLabs scores before Stop 1 are shown with their cost on the button
  (pressing it approves them). A new take the user asks for at a stop shows its cost, and asking approves it. When the
  next job would pass the ceiling, the director stops and offers **Raise by <n> credits**; nothing paid runs past it
  without that press.

## Pieces and order (my proposal)
This is several projects; each is planned and built on its own, in this order:
1. **The director with Stops 1–3** using the tools Studio has today plus the ComfyUI drawing workflow (ElevenLabs
   scores, the look and portraits, ComfyUI-first b-roll and drawings with Higgsfield fallback, Claude judging, the
   library check, the contact sheet, the ceiling, the on-camera stop with today's clips).
2. **The build on the desktop: Claude Code, Stops 4 and 5, the rest of Part 3 and the Shorts.**
3. **ACE-Step scores** on the PC.
4. **ComfyUI lip sync** for on camera.

## Constraints
- Studio stays the existing artifact. Paid tools only through the existing connectors and only inside the ceiling.
- Never overwrite or delete; earlier files moved aside.
- No secrets in files; no personal details sent to outside services.
- The build needs Claude Code installed and signed in on the desktop, and Resolve Studio open there.

## Calls I made (the user to check)
- Claude picks scores from measurements and the brief, not by listening; Stop 1 is where the ear decides.
- The credit ceiling is approved at Stop 1 and covers pictures and on-camera shots together.
- A dropped on-camera line becomes voice-over with new b-roll, checked at the contact sheet for that clip only.
- Studio's own buttons all stay, so the user can step in anywhere.

## Left to the builder
- Layout of the Director panel, the contact sheet and the preview player, within Studio's look.
- Wording of progress lines.
