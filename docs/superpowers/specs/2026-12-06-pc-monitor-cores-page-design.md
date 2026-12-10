# PC Monitor — Cores page (Stage 2) design

Date: 2026-12-06
Status: approved by the user, 2026-12-06
Builds on: `2026-12-06-pc-monitor-design.md` (Stage 1, installed and working)

## Intent

The user's processor is new, and they have read that this chip "uses itself
differently". He does some 3D work and wants to be sure the chip is working
the way it is meant to. This is peace of mind on a new build, not a hunt for
a known fault: nothing has gone wrong.

The Ryzen 9 9950X3D is two eight-core halves that are deliberately unequal:

- **Cache half** — cores 1–8. Three times the cache (96 MB against 32 MB).
  Games run best here. Lower top speed.
- **Speed half** — cores 9–16. Higher top speed.

AMD's driver and Windows decide which half does the work, and Windows rests
("parks") cores it is not using. When that steering is set up wrongly the
chip still works, but games land on the wrong half. When it is set up
correctly, a glance at raw per-core numbers still looks lopsided to someone
who does not know the design. The page exists to say, in plain words, "it is
set up properly and behaving as designed", and to let the user watch all 16 cores
pull their weight during a render.

## What was found on this PC (2026-12-06)

- Windows reports the cache sizes per half: threads 0–15 (cores 1–8) share
  96 MB, threads 16–31 (cores 9–16) share 32 MB.
- AMD's steering software is installed and running: the service
  `amd3dvcacheSvc` ("AMD 3D V-Cache Performance Optimizer Service") and its
  kernel driver `amd3dvcache`.
- Xbox Game Bar is installed, Windows Game Mode is on, and the power plan is
  Balanced. AMD requires all three for the steering to work.
- 16 of 16 cores are enabled.
- No cores were parked at the time of the check.
- Windows has logged no processor hardware errors (no WHEA-Logger events in
  the System log).
- The sensor engine already reads, for the processor: clock `Core #1`–`#16`
  (MHz) and `Core #n (Effective)`; load `CPU Core #1`–`#32` (one per thread)
  and `CPU Total`; temperature `CCD1 (Tdie)`, `CCD2 (Tdie)`; power
  `Core #n (SMU)`; voltage `Core #n VID`. There is no temperature per core.
  These names were checked against a real `--dump` from this PC taken on
  2026-12-06: the load sensors are exactly `CPU Core #1` … `CPU Core #32`
  (no "Thread" in the name), in Windows' thread order, so threads 1–2 are
  core 1, 3–4 core 2, and so on.

## Goals

1. A second page, **Cores**, beside **Temperatures** in the page switcher
   Stage 1 already built.
2. A one-line verdict at the top: "Working as designed", or what needs
   attention.
3. **Set-up ticks** — four yes/no checks that answer "is it using itself
   properly?":
   - AMD cache optimiser running
   - Game Mode on (and Game Bar installed)
   - Balanced power plan
   - 16 of 16 cores enabled
4. **The two halves side by side**, named "Cache half (games)" and "Speed
   half", each with its temperature and its eight cores. Each core shows its
   speed in GHz and how busy it is in %.
5. **Resting cores are labelled "resting"**, in grey, so a quiet half reads
   as normal rather than faulty.
6. A **"Now" line** describing what the chip is doing in plain words.
7. **"Since opened" memory**: whether every one of the 16 cores has run at
   full load since the app started, and the top speed seen. After a render
   The user can confirm every core took part.
8. **Processor errors logged by Windows** in the last 30 days: a count, the
   date of the most recent, and the core where Windows names it.

## Non-goals

- No built-in stress test. The user's own render is the test; the page is where
  he watches it.
- No changing of anything: no parking controls, no power-plan switch, no
  affinity, no "fix it" button. The app stays read-only. Where a tick fails,
  the page says what to do in a sentence and leaves the doing to the user.
- No per-core temperature (the chip does not report one).
- No history graphs or logging to disk.
- Nothing about other parts; the Drivers page is Stage 3.

## Anti-goals

- **Making a healthy chip look broken.** Resting cores, a slower cache half,
  low speeds at idle and one busy core among fifteen idle ones are all
  normal. None of these may ever colour anything amber or red.
- **Crying wolf.** The verdict changes only for the reasons listed under
  "The verdict". Nothing on this page raises a Windows notification.
- **Weighing the app down.** The slow checks (services, settings, the event
  log) run about once a minute, not every two seconds.

## Constraints

- Same app, same window, same single tray icon. Windows 11, this PC only.
- Read-only, as Stage 1.
- The page must still open when the app runs without administrator rights
  or in `--demo`. What cannot be read shows "not available"; it is never
  shown as 0 and never counts as a fault.
- Reinstalling needs one administrator approval at the PC
  (`scripts\Install PC Monitor.cmd`), as before.

## Approaches

**A. Add the page to the existing app, with a small Windows-facts reader
beside the sensor engine — chosen.** Speed, load and chiplet temperature
come from the frames the app already produces every 2 seconds. A new project
reads from Windows what sensors cannot say: cache per half, parked cores,
the AMD service, Game Mode, the power plan, the error log. The rules live in
the tested Core. Trade-off: the set-up ticks refresh about once a minute.

**B. Take everything from Windows and ignore the sensor engine here.** Works
without administrator rights, but Windows' per-core speed figures are
cruder, and the app would have two sources for the same numbers that can
disagree on screen.

**C. A separate Cores program.** Simplest to build, but two apps and two
tray icons — the clutter the user wanted to leave behind.

The user left the choice of approach to Claude (2026-12-06). A was picked: one
app, one source for each number, and it is the shape Stage 1 was built to
extend. Stage 1's design already named a `PcMonitor.SystemHealth` project
for this purpose.

## The page

```
 Temperatures   Cores •                          ● Working as designed

 Now: light use, nothing resting

 Set-up   ✓ AMD cache optimiser running    ✓ Game Mode on
          ✓ Balanced power plan            ✓ 16 of 16 cores enabled

 Cache half (games)      48 °C      Speed half              41 °C
  1   4.9 GHz   12%                  9   3.1 GHz    2%
  2   3.2 GHz    3%                 10   resting
  3   3.0 GHz    1%                 11   3.3 GHz    4%
  ...                               ...
  8   3.0 GHz    1%                 16   3.3 GHz    4%

 Since opened   All 16 cores have run at full load ✓    Top speed 5.6 GHz
 Processor errors logged by Windows (30 days): none
```

Agreed with the user on 2026-12-06 from this sketch: the set-up ticks, the
"since opened" memory, the "resting" label, and no stress test.

### Each core

- **Speed**: the sensor `Core #n` clock, shown in GHz to one decimal place.
- **Busy**: the average of that core's two threads' load. Core *n* is
  threads `CPU Core #(2n−1)` and `CPU Core #(2n)`.
- **Resting**: Windows reports both of the core's threads as parked. A
  resting core shows the word "resting" in grey in place of its numbers.
- A busy-ness bar or shading behind the number is welcome, so that "all 16
  busy" is visible at a glance from across the desk. Colour for busy-ness is
  neutral (not green/amber/red): being busy is not a health state.

### The halves

- Which cores form which half comes from Windows' cache report, not from a
  fixed assumption: the half whose cores share the larger L3 cache is the
  cache half. On this PC that is cores 1–8.
- Each half's temperature is its chiplet sensor: `CCD1 (Tdie)` for cores
  1–8, `CCD2 (Tdie)` for cores 9–16. It is coloured with the processor
  limits Stage 1 already uses (amber 80 °C, red 90 °C).
- If Windows reports the two halves as having equal cache (a different
  chip), the halves are labelled "Cores 1–8" and "Cores 9–16" and the Game
  Mode and optimiser ticks read "not needed". (Claude's call: the page
  should not invent a cache half it cannot see.)
- If the cache report is unavailable or incomplete, the halves are labelled
  the same plain way but those two ticks read "not available", so the
  verdict is grey, not green, and the app asks Windows again each minute
  until it gets an answer. (Changed after the code review, 2026-12-06: the
  first version said "not needed" here, which could have shown green on a
  chip that does need both. A page that could not look must not say all is
  well.)

### The "Now" line

One plain sentence, chosen in this order (Claude's wording and thresholds; a
core is "busy" at 50% load or more):

| Condition | Text |
|---|---|
| readings unavailable | "Core readings are not available" |
| 14 or more cores busy | "All cores working — heavy work such as rendering" |
| speed half resting, at least one cache-half core busy | "Cache half working, speed half resting — a game or similar" |
| 1–13 cores busy | "N cores busy" (singular: "1 core busy") |
| otherwise | "Light use" |

Whenever at least one core is resting and the sentence does not already say
so, ", N resting" is appended; when none are, ", nothing resting".

### Since opened

- **Full load**: a core "has run at full load" once its busy figure has been
  90% or more on any one reading since the app started. The line reads "All
  16 cores have run at full load ✓", or "N of 16 cores have run at full load
  so far" in neutral grey. Not yet having been at full load is not a fault;
  it only means no heavy work has run yet.
- **Top speed**: the highest `Core #n` clock seen on any core since the app
  started, shown for each half ("Top speed 5.2 GHz" / "5.6 GHz"). It is
  shown, not judged: the app does not decide what speed is "enough".
  (Claude's call.)
- Hovering a core shows its own highest speed and highest busy figure.
- This memory is kept while the app runs, whether or not the Cores page is
  showing, and is forgotten when the app exits.

### Processor errors

- Source: the Windows System event log, provider
  `Microsoft-Windows-WHEA-Logger`, last 30 days.
- Shown: "none", or "N corrected, M serious — most recent 3 Dec, core 12".
  Windows gives the processor's APIC ID in these events; the page shows it
  as a core number when it can be matched to one, and omits the core
  otherwise rather than guess.
- **Corrected** errors (event 19 and other warning-level WHEA events) are
  ones the hardware recovered from. **Serious** errors are error-level WHEA
  events (such as event 18, a fatal machine check).
- Only events about the processor count here. WHEA events about other
  hardware (PCI Express links, memory) are left for the Drivers page.
  (Claude's call.)

## The set-up ticks

| Tick | Passes when | If it fails, the page says |
|---|---|---|
| AMD cache optimiser running | service `amd3dvcacheSvc` is running | "AMD's cache optimiser is not running. Reinstall the AMD chipset driver." |
| Game Mode on | Xbox Game Bar is installed and Game Mode is not switched off (`HKCU\Software\Microsoft\GameBar\AutoGameModeEnabled` absent or 1) | "Turn on Game Mode in Windows Settings › Gaming." / "Xbox Game Bar is not installed; games may use the wrong half." |
| Balanced power plan | the active power plan is Balanced | "Windows is on the *X* power plan. AMD recommends Balanced for this chip." |
| 16 of 16 cores enabled | Windows reports as many enabled cores as the chip has | "Only N of 16 cores are enabled. Check the BIOS." |

A tick whose answer cannot be read shows a grey dash and "not available",
and does not count as a failure.

## The verdict

| State | Shown | Colour |
|---|---|---|
| every tick was read and passes (or is not needed), the error log was read and holds no processor errors | "Working as designed" | green |
| nothing wrong was found, but a tick or the error log could not be read, or the first check has not finished | "Checking…" until the first check finishes, then "Could not check everything" | grey |
| any tick fails | "Check set-up" plus the tick's sentence | amber |
| corrected processor errors in the last 30 days, none serious | "N corrected errors logged" | amber |
| any serious processor error in the last 30 days | "N serious errors logged" | red |

The worst state wins: red, then amber, then grey, then green. Green is only
shown when everything was actually checked; a page that could not look must
not say all is well, the same rule Stage 1 applies to temperatures. In the
grey state the item that could not be read shows "not available" beside it,
and the tab carries no dot. In `--demo` the canned readers answer everything,
so the demo verdict is green. (Claude's call, after the reviewer's
question.)

A chiplet temperature in amber or red colours that
half's temperature but does not change this page's verdict: temperature is
already the Temperatures page's job, and its headline and the tray report it.

**The Cores tab carries a small dot** when the verdict is amber or red, so a
problem is visible without opening the page. The tray icon, its tooltip and
Windows notifications stay about temperatures only. (Claude's call: a failed
set-up tick is worth knowing but is not an emergency by the clock.)

## How often things refresh

- Speed, load, chiplet temperature, resting: every refresh (2 seconds).
- Set-up ticks and the error log: when the app starts, then about once a
  minute. The page needs no refresh button.

## Parts of the how that are decided

- Approach A, as above. A new project `PcMonitor.SystemHealth` holds the
  Windows readers; `PcMonitor.Core` holds the model and every rule on this
  page (halves, "Now" line, since-opened memory, verdict, wording) with
  unit tests; `PcMonitor.App` holds the page.
- The Windows readers sit behind an interface defined in Core, like
  `ISensorSource`, with a canned implementation for `--demo` and for tests.
  `--demo` shows a healthy chip in light use; `--demo-hot` shows all 16
  cores busy so the page can be seen in its rendering state.
- A Windows reader that fails (a service query refused, the event log
  unreadable) yields "not available" for its own item and never stops the
  page or the temperature screen. Slow readers must not delay the 2-second
  refresh.
- Core logic is written test-first, as in Stage 1.
- The README gains a section explaining the page: the two halves, what
  "resting" means, the ticks, and what the verdict colours mean.

## Left to the builder

- Exact styling of the grid, within "small, dark, readable from across the
  desk" and consistent with the Temperatures page. The window may grow
  taller on this page.
- Which Windows interface reports parked cores (CPU set information or the
  "Parking Status" performance counter), cache per core, the power plan and
  whether Game Bar is installed — any that works without extra installs.
- How WHEA events are told apart as processor / not processor, and how an
  APIC ID is matched to a core number.
- Whether "resting" needs a moment of persistence to stop flicker.

## Checking it works

- Unit tests for every rule above.
- In `--demo` and `--demo-hot`, by eye and screenshot.
- On the real PC after reinstalling: confirm `CCD1` really is the cache
  half's temperature by loading only cores 1–8 for a minute and seeing which
  chiplet warms; the ticks match what was found on
  2026-12-06; the halves are the right way round; a Blender (or similar)
  render, or any all-core job, turns the "Now" line to "All cores working"
  and completes "All 16 cores have run at full load".
