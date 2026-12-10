# Studio director, piece 1 (Stops 1–3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the user presses **Let Claude make the film** on a film's Review page and Studio walks the film from shot list to
the Part 2 handover by itself: two takes of each piece, Claude picks, free tools first, stopping only at Stop 1 (the
first mix, look and credit ceiling), Stop 2 (the contact sheet) and Stop 3 (on camera).

**Architecture:** A pure step machine (`js/director/plan.js`, `nextMove(state, view)`) decides the one next thing to
do from the film's saved state; an executor (`js/director/run.js`) carries it out through an injected `ops` object
that app.js builds from Studio's existing functions (startTake, startAudioTake, startJoin, startFit, startMix,
startPortraits, approvePart2 …). New helpers judge takes with Claude (`judge.js`), handle the credit ceiling
(`ceiling.js`), match the B-roll library (`library.js`) and make quick score previews (`tools/quickmix.js`). ComfyUI
gains a text-to-image drawing workflow set up from Probe like Animate. A Director panel sits at the top of Review.

**Tech Stack:** plain ES modules in the Studio artifact, `node --test` with `tests/fake-host.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-28-six-minutes-studio-director-design.md` (piece 1 of its "Pieces and order").

## Global Constraints
- Studio stays the existing artifact; capabilities unchanged. Version label becomes **v43**.
- Paid tools (Higgsfield, ElevenLabs) only: the two scores and the portraits approved by the start press; everything
  else only inside `director.ceiling`. A failed paid job is never re-fired by the director.
- One try, then fall back or stop: a ComfyUI take that fails counts as a used attempt; an op that throws pauses the
  director with `director.error` and a plain message; no loops.
- Never overwrite or delete the user's files or takes; earlier files moved aside, as everywhere in Studio.
- The user's own buttons keep working; anything the user does by hand wins (`picks[id].by = "jon"` is never overwritten by Claude).
- The director runs only on the computer that started it (`director.runner` = COMPUTERNAME) and only while that film
  is open in Studio there; the other computer shows its state read-only.
- Plain British English in every message the user sees; no model identifiers in the repo; no personal details sent out.
- Two takes per picture (b-roll, line drawing, animated); one take per Blender version, per sound effect and per
  on-camera clip. ComfyUI first for b-roll, drawings and animated; Higgsfield only when neither ComfyUI take is
  `goodEnough`. Stable Audio first for sound effects; ElevenLabs only when the Stable Audio take failed or is quiet.

## Review Focus
1. Studio reopened (or the computer restarted) mid-run: the director must resume from saved state without starting a
   second take, a second score batch or a second portrait pair. → plan.js tests "resumes without repeating".
2. Laptop and desktop both open on the same film: only the runner acts. → run.js test "other computer never acts".
3. The user presses a button by hand while the director runs (chooses another take, approves, redoes): the director must
   accept it and never undo it. → plan.js test "The user's choice wins".
4. Claude can't see pictures (permission not granted) or answers badly: the director must still reach Stop 2, with
   the newest take chosen and a reason saying the user should pick. → judge.js test "no pictures".
5. A paid fallback whose estimate is unknown (null) or would pass the ceiling: never started; Stop "ceiling" with
   **Raise by n**. → plan.js tests "unknown cost stops", "over ceiling stops".

---

## Director state (all tasks use this shape)

```
state.director = {
  on: true, paused: false, runner: "DESKTOP-1", startedAt,
  stop: null | "mix" | "sheet" | "oncam" | "ceiling",
  done: { mix: at|null, sheet: at|null, oncam: at|null, part2: at|null },
  ceiling: number|null, spent: number, raiseNeed: number|null,
  estimates: { shots: {[id]: n|null}, clips: {[id]: n|null} },
  picks: { [holderId]: { n, runnerUp: n|null, reason, goodEnough, by: "claude"|"jon", at } },
  library: { [assetId]: { match: { id, file, description }|null, reason } },
  previews: { [scoreTakeN]: file },
  autoApproved: [holderId],      // approvals the director made before the user's stop (score, drawings for derived versions)
  sheetOnly: [assetId]|null,     // after a dropped on-camera line: the mini contact sheet
  error: null | { move, text, at },
}
```

---

### Task 1: The step machine

**Files:**
- Create: `six-minutes-studio/js/director/plan.js`
- Test: `six-minutes-studio/tests/directorplan.test.mjs`

**Interfaces:**
- Produces: `nextMove(state, view) -> Move`, `startDirector(state, {runner, now}) -> director`, `DIRECTOR_STEPS`
  (labels for the panel), `stepStatus(state, view) -> [{ key, label, status: "done"|"running"|"waiting"|"todo" }]`.
- `view` (gathered by the executor, never saved): `{ hasLineScript, transcript, comfy: { broll, t2i, i2v } (ready
  flags), canSeePictures, scoreCost: n|null, sfxCost: {[id]: n|null}, busyIds: Set, part2InFlight }`.
- `Move` is one of:
  `{op:"planShots"}` `{op:"planMusic"}` `{op:"join"}` `{op:"scoreCost"}` `{op:"scoreTakes"}` `{op:"pickScore"}`
  `{op:"fit"}` `{op:"mix"}` `{op:"previews"}` `{op:"suggestLook"}` `{op:"portraits"}` `{op:"estimate"}`
  `{op:"library", id}` `{op:"take", id, tool, paid, cost}` `{op:"pick", id}` `{op:"approveSource", id}`
  `{op:"sfxTake", id}` `{op:"sfxFallback", id, cost}` `{op:"clipTake", id, cost}` `{op:"clipCheck"}`
  `{op:"shotForLine", lineId}` `{op:"part2"}` `{stop:"mix"|"sheet"|"oncam"}` `{stop:"ceiling", need}`
  `{wait: text}` `{done: true}` `{idle: true}` (director off or paused).

Order of moves (each only when the one before is satisfied): shot list → music plan → voiceover joined (not
`joinStale`) → score cost → two score takes → pick score (approves it, adds to `autoApproved`) → fit → mix →
previews of the other done score takes → look → two portraits → estimates → library check per picture shot →
**Stop 1** (until `done.mix`) → pictures in script order (`orderByScript`), sound effects → **Stop 2** (until
`done.sheet`) → one take per on-camera clip → clip check → **Stop 3** (until `done.oncam`) → shots for dropped lines
(then pictures for them, then Stop 2 with `sheetOnly`) → part2 → done.

Picture rule for one asset (kind `broll`, `lineart`, `animated`): ComfyUI tool when `view.comfy` has the matching
flag (`broll`, `t2i`, `i2v`); attempts = takes with that tool (failed ones count). Under 2 ComfyUI attempts → take
with ComfyUI. Then `pick` (if not picked for the current set of done takes). Picked and `goodEnough` → done. Not
good enough, or ComfyUI not ready → Higgsfield takes until 2 Higgsfield attempts, each a paid move, then `pick`
across all done takes. No done take at all after all attempts → the asset is left for Stop 2, marked "couldn't be
made". `animated` with no i2v workflow is left for Stop 2 the same way (no Higgsfield fallback). `blender`: one
take, after the source drawing is approved (`approveSource` approves the drawing's picked take first). A take in
progress (`view.busyIds` or a queued/running take) → `{wait}` for that asset, and the machine moves on to the next
asset only for jobs in other lanes (ComfyUI is one lane: one ComfyUI move at a time).

Paid moves carry `cost` from `director.estimates` (or `view.sfxCost`). `cost == null` or
`spent + cost > ceiling` → `{stop:"ceiling", need}` where `need` = the cost, or the shortfall.

- [ ] **Step 1: Write the failing tests** in `tests/directorplan.test.mjs`, building states by hand:
  - "first move is the shot list": empty assets → `{op:"planShots"}`.
  - "waits for the join": shots + audio planned, `mix.voiceover.status: "running"` → `{wait}`.
  - "two scores then pick": score with 0 takes → `scoreCost` when `view.scoreCost` is null and no estimate on the
    item, else `scoreTakes`; two done score takes, no `picks.SCORE` → `pickScore`.
  - "stop 1 waits for the user": everything up to estimates and library done, `done.mix` null → `{stop:"mix"}`.
  - "comfy first, two attempts": broll asset, `view.comfy.broll` true, 0 takes → `{op:"take", tool:"comfyui",
    paid:false}`; 1 failed comfy take → same; 2 done comfy takes, not picked → `{op:"pick"}`.
  - "falls back to Higgsfield when not good enough": 2 comfy takes, `picks[id].goodEnough: false` → `{op:"take",
    tool:"higgsfield", paid:true, cost: estimates.shots[id]}`.
  - "over ceiling stops": same with `spent: 90, ceiling: 100, estimates.shots[id]: 20` → `{stop:"ceiling", need:10}`.
  - "unknown cost stops": `estimates.shots[id]: null` → `{stop:"ceiling", need:null}`.
  - "The user's choice wins": `picks[id].by: "jon"` with take 1 chosen → no `pick` move for that asset.
  - "resumes without repeating": score takes `queued` → `{wait}`, never `scoreTakes`; portraits takes running → wait.
  - "lineart without a drawing workflow goes to Higgsfield": `view.comfy.t2i` false → `tool:"higgsfield"`.
  - "blender waits for its drawing, then one take": source picked but not approved → `approveSource`; approved →
    `take` tool `blender`; one done take → no second take.
  - "sound effects: Stable Audio, then ElevenLabs": failed or `quiet` Stable Audio take → `sfxFallback` with cost.
  - "on camera after Stop 2": `done.sheet` set, presenter asset with no take → `clipTake`; all done → `clipCheck`
    once, then `{stop:"oncam"}`.
  - "paused is idle": `paused: true` → `{idle:true}`.
- [ ] **Step 2: Run** `cd six-minutes-studio && node --test tests/directorplan.test.mjs` — expect failures (module missing).
- [ ] **Step 3: Implement** `nextMove`, `startDirector` (returns the state shape above with `on: true`, `runner`,
  `startedAt: now`, `spent: 0`, empty maps) and `stepStatus` in `js/director/plan.js`. Pure: no I/O, no clock reads.
  Reuse `orderByScript` and `onCameraConflict` from `shots.js`, `joinStale`/`fitStale`/`mixStale` from `mixplan.js`.
- [ ] **Step 4: Run** the test file — expect PASS; then `node --test` — all pass.
- [ ] **Step 5: Commit** `git add six-minutes-studio/js/director/plan.js six-minutes-studio/tests/directorplan.test.mjs && git commit -m "Director: the step machine"`

### Task 2: Judging takes

**Files:**
- Create: `six-minutes-studio/js/director/judge.js`
- Test: `six-minutes-studio/tests/directorjudge.test.mjs`

**Interfaces:**
- Consumes: `askJson` (`claude.js`), `readImages`, `canSendImages` (`images.js`), `runProcess` (`proc.js`), `tool("ffmpeg")`.
- Produces:
  - `stillArgs(file, out, atS) -> string[]` (pure ffmpeg args: `-y -ss <atS> -i <file> -frames:v 1 -vf scale=640:-2 <out>`).
  - `stillsFor(host, file, { lengthS, outBase }) -> [paths]`: a `.png`/`.jpg` take is its own still; a video gets 3
    stills at 10%, 50% and 90% of `lengthS` as `<outBase>_s1.png` … `_s3.png` (skipped if already there).
  - `pickTake(host, { asset, takes: [{ n, tool, file, lengthS }], dir }) -> { n, runnerUp, reason, goodEnough }`.
  - `pickScore(host, { brief, filmS, takes: [{ n, lengthS, meanDb, peakDb, quiet }] }) -> { n, runnerUp, reason }`.
  - `PICK_INSTRUCTIONS`, `SCORE_INSTRUCTIONS` (exported strings).

`PICK_INSTRUCTIONS` must carry the skill's picture rules in short: dark documentary look; for line art, fine
single-weight light lines on pure black, no fill, no text, no frame; no readable invented text, no logos, no
distorted hands or faces; matches the line it sits under. Answer `{"pick": n, "runnerUp": n|null, "reason": "<one
plain sentence>", "goodEnough": bool}`. Stills go in `images` in take order, and `data` lists which stills belong to
which take. `SCORE_INSTRUCTIONS`: Claude can't hear; pick from measurements against the brief and the film length
(prefer a take within 10% of `filmS`, not quiet, with headroom); `{"pick", "runnerUp", "reason"}`.

- [ ] **Step 1: Write the failing tests:**
  - "stills from a video at 10, 50 and 90 per cent": FakeHost records `runProcess` calls; `lengthS: 10` → `-ss`
    values `1`, `5`, `9`.
  - "a still image is its own still": `file` ending `.png` → no ffmpeg call, returns `[file]`.
  - "pick is one of the takes": Claude answers `pick: 7` for takes 1 and 2 → throws a `ClaudeError` with code `invalid`.
  - "no pictures": `canSendImages` false → returns `{ n: <newest done take>, runnerUp: <other>, goodEnough: true,
    reason: "Claude couldn't look at the pictures, so pick at the contact sheet." }` without asking Claude.
  - "score pick from measurements": data sent to Claude includes each take's `lengthS`, `meanDb`, `filmS`.
- [ ] **Step 2: Run** `node --test tests/directorjudge.test.mjs` — fail.
- [ ] **Step 3: Implement** `js/director/judge.js`. `pickTake` uses `tier: "default"`; validate `pick` and
  `runnerUp` against the given `n`s and `reason` non-empty.
- [ ] **Step 4: Run** — pass; `node --test` — all pass.
- [ ] **Step 5: Commit** "Director: judging takes".

### Task 3: Credit ceiling and estimates

**Files:**
- Create: `six-minutes-studio/js/director/ceiling.js`
- Modify: `six-minutes-studio/js/tools/higgsfield.js` (export `shotParams(settings, kind, prompt)`, the params the
  runner builds today for `broll`/`lineart`, and use it in `start`)
- Test: `six-minutes-studio/tests/directorceiling.test.mjs`, extend `tests/higgsfield.test.mjs`

**Interfaces:**
- Consumes: `estimateCredits(host, tool, params)` (`tools/hfmedia.js`), `clipParams`, `clipSeconds`, `lineLengthS`,
  `clipPrompt` (`presenter.js`).
- Produces:
  - `estimateAll(estimate, state, { settings, transcript }) -> { shots: {[id]: n|null}, clips: {[id]: n|null} }`:
    every live picture asset that can fall back to Higgsfield (`broll`, `lineart`; not `blender`, `animated`,
    or an asset with a library match) priced once with `estimate_video_cost`/`estimate_image_cost` and
    `{ params: shotParams(...) }`; every presenter asset with `estimate_video_cost` and `clipParams`.
  - `proposedCeiling(estimates) -> { total, unknown }`: shots × 2 + clips × 1; `unknown` = count of nulls.
  - `addSpend(director, cost) -> director` (pure), `raise(director, by) -> director` (pure, clears `raiseNeed`).
- [ ] **Step 1: Failing tests:** "ceiling is two Higgsfield takes per shot and one per clip" (shots {A:10,B:20},
  clips {C:30} → total 90); "unknown estimates are counted, not guessed" ({A:null} → total 0, unknown 1); "library
  matches are left out"; "raise adds and clears the need"; higgsfield: "shotParams matches what start sends".
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement.** `shotParams` returns exactly today's object (`model` from `settings.videoModel` or
  `imageModel`, `prompt`, `aspect_ratio: "16:9"`, `count: 1`, `use_unlim: false`, plus `mode: "pro"`, `sound: false`
  for video); `start` calls it.
- [ ] **Step 4: Run** — pass; `node --test` — all pass.
- [ ] **Step 5: Commit** "Director: credit ceiling".

### Task 4: ComfyUI drawing workflow (text to image)

**Files:**
- Modify: `six-minutes-studio/js/i2vmap.js` (add `mapT2i`, `setupDrawing`), `js/settings.js` (`comfy.t2i: { workflow:
  null, nodes: {} }`, default workflow `<root>\ComfyUI workflows\drawing_t2i.json`), `js/tools/comfyui.js`
  (`t2iConfig`, `t2iReady`, lineart jobs), `js/shots.js` (allow `comfyui` for `lineart`), `js/redo.js`
  (`setTool` accepts `lineart`), `js/ui/probe.js` + `js/app.js` (a **Drawing workflow** row with **Set it up**,
  the same flow as Animate: `findExports`, choices when the prompt box is unclear)
- Test: extend `tests/i2vmap.test.mjs`, `tests/comfyui.test.mjs`, `tests/redo.test.mjs`, `tests/shots.test.mjs`, `tests/probe.test.mjs`

**Interfaces:**
- Produces: `mapT2i(wf, {prompt}) -> { nodes }` (prompt, output = a box with `filename_prefix` whose class is a
  still-image saver, seed, width/height; **no** Load Image box allowed: "This workflow takes a picture in. Use a
  text-to-image template for drawings."), `setupDrawing(host, root, path, {now, prompt}) -> line` (saves
  `comfy.t2i`), `t2iReady(host, comfy) -> {ok, why}` (needs prompt and output), `MSG_T2I_NOT_READY = "Set up the
  drawing workflow (see Probe)"`.
- Runner: a job with `input.kind === "lineart"` and tool `comfyui` uses `t2iConfig(comfy)`, an output path ending
  `.png` (`startTake` gives `base + ".png"` for comfyui line art), no ffmpeg step: the saved image is copied to
  `input.out` (read and write, never moving ComfyUI's file). The upload/prefix logic is shared; prefix folder
  `drawings/`.
- [ ] **Step 1: Failing tests:** "mapT2i finds prompt, output and seed in a Flux-style export" (fixture
  `tests/fixtures/comfy_t2i_api.json`, write a small one by hand: CLIPTextEncode → KSampler positive, SaveImage);
  "mapT2i refuses a workflow with Load Image"; "comfy line art saves a png without ffmpeg"; "setTool lets line art
  use ComfyUI"; "the shot list keeps comfyui line art"; probe "Drawing workflow row says Set it up until mapped".
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement**, reusing `mapI2v`'s prompt-finding (factor the shared part into one function).
- [ ] **Step 4: Run** — pass; `node --test` — all pass.
- [ ] **Step 5: Commit** "ComfyUI drawing workflow".

### Task 5: Library match and library takes

**Files:**
- Create: `six-minutes-studio/js/director/library.js`
- Modify: `six-minutes-studio/js/redo.js` (add `useLibraryClip`)
- Test: `six-minutes-studio/tests/directorlibrary.test.mjs`, extend `tests/redo.test.mjs`

**Interfaces:**
- Consumes: `readCatalogue(host, root)` (`libraryio.js`), `askJson`.
- Produces:
  - `candidates(entries, asset, max = 40) -> entries` (pure: live entries, `in_library` true, `status` not
    `rejected`, ranked by shared words between the asset's `desc` + `line` and the entry's `description`, `tags`,
    `setting`, `period`).
  - `matchLibrary(host, { asset, entries, root }) -> { match: { id, file, description }|null, reason }`:
    Claude picks one candidate id or null (`{"id": "BR-123"|null, "reason"}`); `file` = `<root>\` + `library_path`.
    No candidates → `{ match: null, reason: "Nothing in the library like this." }` without asking.
  - `useLibraryClip(ctx, assetId, match) -> take`: adds a done take `{ n, tool: "library", file: match.file,
    libraryId: match.id, status: "done", at }`, chooses it, not approved. Refuses while a take is in progress.
- [ ] **Step 1: Failing tests:** "candidates skip rejected and not-in-library clips"; "no candidates, no Claude
  call"; "match must be a candidate id" (Claude answers an unknown id → `ClaudeError` `invalid`); "library take is
  chosen and done, file unchanged on disk".
- [ ] **Step 2: Run** — fail. **Step 3: Implement.** **Step 4: Run** — pass; full suite passes.
- [ ] **Step 5: Commit** "Director: B-roll library match".

### Task 6: Quick score previews and a shot for a dropped line

**Files:**
- Create: `six-minutes-studio/js/tools/quickmix.js`
- Modify: `six-minutes-studio/js/shots.js` (add `addShotForLine`)
- Test: `six-minutes-studio/tests/quickmix.test.mjs`, extend `tests/shots.test.mjs`

**Interfaces:**
- Produces:
  - `quickMixArgs({ voice, score, out, seconds = 60, musicDb = -26 }) -> string[]` (pure): voice and score, first
    `seconds`, score lowered by `musicDb` and ducked under the voice with `sidechaincompress`, stereo 48 kHz WAV.
  - `quickMix(host, { voice, score, out }) -> out` (runs ffmpeg; refuses if `out` exists: moves nothing, returns it).
  - `addShotForLine(host, store, { lineId, line, lineIndex, scriptText }) -> asset`: one Claude call with
    `SHOT_INSTRUCTIONS` limited to that line (one b-roll or line-art shot), next free HF id (same rule as
    `redo.js` `nextId`, counting removed assets), tool `comfyui` for b-roll when `prefs.preferComfy`.
- [ ] **Step 1: Failing tests:** "quick mix args duck the score under the voice" (args contain `sidechaincompress`,
  `-t 60`, the two inputs in order voice, score); "an existing preview is not replaced"; "a shot for a dropped line
  takes the next free id after removed ones".
- [ ] **Step 2–4:** run (fail), implement, run (pass; full suite).
- [ ] **Step 5: Commit** "Quick score previews and a shot for a dropped line".

### Task 7: The executor

**Files:**
- Create: `six-minutes-studio/js/director/run.js`
- Test: `six-minutes-studio/tests/directorrun.test.mjs`

**Interfaces:**
- Consumes: `nextMove`, `startDirector` (Task 1); `addSpend` (Task 3).
- Produces: `makeDirector({ store, ops, gatherView, computer, now, log }) -> { start(), pause(), carryOn(),
  kick(), stop(), approveStop(kind, opts), raise(by) }`.
  - `ops` has one async function per `Move.op` (names identical), each taking `(move)`; app.js builds them (Task 9).
  - `kick()` (debounced 500 ms, one move at a time): returns at once unless `director.on`, not paused and
    `director.runner === computer`; gets `view = await gatherView()`, `move = nextMove(state, view)`; `stop` moves
    set `director.stop` (and `raiseNeed`) and end; `wait`/`idle`/`done` end; an `op` runs `ops[move.op](move)`; a
    paid op adds `move.cost` to `spent` **before** calling the op; on success `kick()` again; on a throw: set
    `director.error = { move: move.op, text, at }`, `paused: true`, `log` it, and stop. Never retries.
  - `start()`: `store.update` sets `state.director = startDirector(...)` unless one is on (then only clears
    `paused`/`error`); `carryOn()` clears `paused`, `error`, `stop: "ceiling"`; `raise(by)` uses `raise()`.
  - `approveStop("mix", { portrait, ceiling })` calls `ops.approveMixStop`; `"sheet"` → `ops.approveSheet`;
    `"oncam"` → `ops.approveOnCam`; then sets `done[kind]`, clears `stop`, kicks.
- [ ] **Step 1: Failing tests** (fake store, fake ops recording calls):
  - "runs moves until a wait": `gatherView` + a state that yields `planShots`, then `planMusic`, then `wait` → ops
    called in that order, once each.
  - "other computer never acts": `runner: "LAPTOP"`, `computer: "DESKTOP"` → no op called.
  - "an op that throws pauses with the message" and is not called again on the next `kick()`.
  - "paid spend is recorded before the op runs" (`spent` updated even when the op then throws).
  - "a stop move sets director.stop and calls nothing".
  - "approveStop marks the stop done and carries on".
- [ ] **Step 2–4:** run (fail), implement, run (pass; full suite).
- [ ] **Step 5: Commit** "Director: the executor".

### Task 8: The Director panel and the three stops

**Files:**
- Create: `six-minutes-studio/js/ui/director.js`
- Modify: `six-minutes-studio/js/ui/review.js` (panel at the top of the film's Review), `css/studio.css`
- Test: `six-minutes-studio/tests/directorui.test.mjs`

**Interfaces:**
- Produces: `directorPanel(model, actions) -> Node` using `dom.js` helpers, as the other panels do.
  - `model`: `{ state, steps (stepStatus), view, thisComputer, costs: { scores, portraits } }`.
  - `actions`: `start, pause, carryOn, raise(by), approveStop(kind, opts), useScore(n), swap(id), redo(id, note),
    useLibrary(id), drop(id), keep(id), anotherLook()`.
- Panel contents:
  - Off: **Let Claude make the film** with the line "Makes two scores in ElevenLabs (n credits) and two portraits
    (n credits); nothing else paid until you approve the first mix." (`?` when a cost is unknown).
  - On: the steps with status, the stop waiting for the user, credits `spent of ceiling`, **Pause** / **Carry on**, and
    `director.error.text` when set. On the other computer: "Claude is running this film on <runner>."
  - **Stop 1:** the mix player (existing mix file), Claude's score reason, each other score take with its quick
    preview player and **Use this score**; the two portraits with **Use this one** (required before approving) and
    **Another look**; the ceiling ("Up to n credits for pictures and on camera; k costs unknown") with an editable
    number; **Approve the mix**.
  - **Stop 2:** the contact sheet in film order (or only `sheetOnly`): per clip the narration line, the chosen take
    (still or player), the runner-up, Claude's reason, badges "From the library" / "Higgsfield" / "Couldn't be
    made"; **Swap**, **Redo with a note**, **Use the library clip** (when matched); **Approve the pictures**.
  - **Stop 3:** each on-camera clip with its player, the sync line from the clip check, **Keep**, **Redo with a
    note**, **Drop (voice-over instead)**; **Approve on camera**.
  - **Ceiling stop:** "The next job needs n more credits." **Raise by n** and **Pause**.
- [ ] **Step 1: Failing tests** (render to the fake DOM as `tests/part2ui.test.mjs` does): "off shows the start
  button with both costs"; "stop 1 needs a portrait before Approve"; "contact sheet lists clips in film order with
  reasons"; "sheetOnly shows only those clips"; "other computer is read-only"; "ceiling stop offers Raise by the
  need".
- [ ] **Step 2–4:** run (fail), implement, run (pass; full suite).
- [ ] **Step 5: Commit** "Director panel and stops".

### Task 9: Wiring in app.js

**Files:**
- Modify: `six-minutes-studio/js/app.js`, `six-minutes-studio/index.html` (version v43)
- Test: extend `tests/applink.test.mjs` only where it already covers wiring; the ops themselves are thin calls.

**Interfaces:**
- Consumes: everything above plus existing `buildShotList`, `planAudio`, `getEstimate`, `startAudioTake`,
  `chooseAudio`, `approveAudio`, `startJoin`, `startFit`, `startMix`, `approveMix`, `suggestLooks`, `setLook`,
  `startPortraits`, `approvePortrait`, `startTake`, `choose`, `approve`, `setTool`, `checkClipAudio`,
  `setCameraLines`, `approvePart2`, `editItem`, `measure`.
- Builds `ops` (one per `Move.op`), each reusing the code paths the existing buttons use (`planShots` reads the
  handover and script exactly as the Make shot list button does; move that body into a function both call):
  - `pickScore` measures each done take (`measure`), calls `pickScore`, then `chooseAudio` + `approveAudio`, adds
    `SCORE` to `autoApproved`, records `picks.SCORE`.
  - `take` calls `setTool` when needed, then `startTake`; `pick` gathers the asset's done takes, `stillsFor` into
    `<film>\studio\tmp\director_stills\`, `pickTake`, then `choose` + record `picks[id]` (skipped when
    `picks[id].by === "jon"`).
  - `sfxFallback`: `editItem` source `elevenlabs`, `getEstimate`, `startAudioTake`.
  - `approveMixStop({portrait, ceiling})`: `approvePortrait`, `approveMix`, set `ceiling`.
  - `approveSheet`: `approve` every live picture asset with a done chosen take, `approveAudio` every sound effect.
  - `approveOnCam`: `approve` every kept clip; `drop(id)` = `setCameraLines` without it + queue `shotForLine`.
  - `part2`: `approvePart2({ ...ctx(), root: app.root })`.
- `gatherView()`: line script and transcript from `app.review`, `comfy` ready flags (`i2vReady`, `t2iReady`, b-roll
  workflow present), `canSendImages`, busy ids from `app.jobs.list()`, `part2InFlight()`.
- Hand actions mark `picks[id].by = "jon"` (choose, swap, redo) so the director never overrides them.
- The director kicks on every store save and job change for the open film, and on opening a film whose
  `director.on` is true and `runner` is this computer. Closing the review stops kicking (state stays).
- [ ] **Step 1:** Add the wiring; run `node --test` — all pass (including `tests/syntax.test.mjs`).
- [ ] **Step 2:** Walk the acceptance steps of Task 10 against a fake film in the tests where practical
  ("director opens on a film with no shot list and proposes Let Claude make the film").
- [ ] **Step 3: Commit** "Director wired into Review (v43)".

### Task 10: Acceptance notes

**Files:**
- Modify: `six-minutes-studio/docs/acceptance-slice1.md` (new section "Claude makes the film (version 43)")

- [ ] **Step 1:** Write the steps the user follows on their PC: open a film with an approved script and a recorded voice;
  set up the Drawing workflow in Probe; press **Let Claude make the film**; Stop 1 (hear the mix, try another
  score, pick a portrait, check the ceiling, approve); watch the pictures run (ComfyUI on the desktop first); Stop
  2 (swap one, redo one with a note, approve); Stop 3 (keep, drop one and see its new clip on the mini sheet);
  Part 2 handover written. Plus: close Studio mid-run and reopen (it carries on without repeating); open the same
  film on the laptop (read-only line); a ceiling stop.
- [ ] **Step 2: Commit** "Acceptance: Claude makes the film (v43)".
