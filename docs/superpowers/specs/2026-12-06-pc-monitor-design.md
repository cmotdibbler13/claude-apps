# PC Monitor — design

Date: 2026-12-06
Status: draft, awaiting the user's approval

## Intent

The user has a new build (Whitebox-4) and wants to keep an eye on it. HWiNFO shows
the right numbers but buries them in hundreds of sensors. He wants his own
small app that shows the main temperature of each part at a glance and keeps
everything else out of sight until he asks for it.

Later he also wants to know two things: whether his processor cores are
running properly, and whether any drivers are causing problems.

## The machine

| Part | Model |
|---|---|
| Motherboard | ASUS ROG Crosshair X870E Hero |
| Processor | AMD Ryzen 9 9950X3D (16 cores, 32 threads, two chiplets) |
| Graphics | NVIDIA GeForce RTX 4060 Ti 16 GB (plus the processor's built-in Radeon graphics, ignored) |
| Drives | Lexar THOR PRO 1 TB, Lexar NM790 4 TB, 2 × Solidigm 2 TB (all NVMe) |
| Memory | 64 GB |

Windows 11 Pro. The app only needs to work on this machine.

## Goals

1. A main screen with one row per part: processor, graphics card,
   motherboard, drives. Each row shows the main temperature and one or two
   supporting numbers. Each temperature is coloured green, amber or red.
2. One overall status line: "All normal", or which part needs attention.
3. A "Show all sensors" button that reveals everything the engine can read,
   grouped by part. Hidden by default every time the app opens.
4. Runs as its own app with its own window and a tray icon.
5. Later pages, built after the temperature screen works:
   - **Cores:** is each core running properly?
   - **Drivers:** is any driver causing problems?

## Non-goals

- Fan control, overclocking, RGB, or changing any hardware setting. Read-only.
- Long-term logging, graphs over days, exporting data.
- Monitoring other computers or remote viewing.
- Supporting other hardware. It may work elsewhere; that is not tested.

## Anti-goals

- The main screen must never turn into HWiNFO. If a number is not one of the
  main temperatures or its one or two supporting numbers, it belongs behind
  "Show all sensors" or on a later page.
- No alert noise. A warning appears only when something stays out of range,
  not on a momentary spike.

## Approaches considered

**A. Self-contained app with a built-in sensor engine (chosen).** The app
reads the hardware itself using the open-source LibreHardwareMonitor library
and the PawnIO driver. One free app, nothing else to keep running. Risk: the
board is new, so some motherboard sensors may be missing or unlabelled.

**B. A clean face on HWiNFO.** HWiNFO runs hidden and the app reads its
shared feed. Best coverage of new hardware, but two programs to run, and the
free HWiNFO switches the feed off every 12 hours unless a Pro licence is
bought.

**C. Windows built-ins only, no driver.** Dropped: Windows cannot report the
processor temperature without a driver, which fails the first goal.

The user picked A on 2026-12-06 and approved downloading what it needs.

## How it is built (Claude's calls, not things the user chose)

- **Language and toolkit:** C# on .NET 10, WPF for the window. Windows-only
  is fine here, and the sensor library is a .NET library, so there is no
  bridging layer.
- **Sensor engine:** `LibreHardwareMonitorLib` from NuGet, with the PawnIO
  driver installed on the machine.
- **Administrator rights:** reading these sensors needs them. The app asks
  Windows for administrator rights when it starts. An optional "Start with
  Windows" setting registers a scheduled task that starts it at sign-in with
  those rights already granted, so there is no prompt each time.
- **Location:** `C:\Users\<you>\PC Monitor`, its own git repository, separate
  from the website.
- **Refresh:** every 2 seconds.

## Main screen

```
PC Monitor                                          ● All normal
Processor     Ryzen 9 9950X3D        48 °C    load 6%
Graphics      RTX 4060 Ti            52 °C    load 0%    fans off
Motherboard   Crosshair X870E Hero   38 °C    pump 2,240 rpm   memory 40 °C
Drives        Lexar 1TB 43°   Lexar 4TB 59°   Solidigm (D:) 43°   Solidigm (E:) 46°
                                                [ Show all sensors ]
```

- Each row also keeps the highest value seen since the app started, shown
  small beside the current value.
- Which sensor is "the main temperature" for each part is chosen by rule
  (below), not by position in a list, so a sensor being absent degrades one
  row rather than breaking the screen.
- A row whose main sensor cannot be read shows "not available" in grey and
  does not count as a warning.

### Main sensor per part

| Row | Main temperature | Supporting numbers |
|---|---|---|
| Processor | the package temperature (Tctl/Tdie) | total load |
| Graphics | GPU core temperature | load, fan state |
| Motherboard | the board temperature sensor | AIO pump speed, warmest memory stick |
| Drives | each drive's composite temperature | none on the main screen |

### Colour limits (starting values, editable in a settings file)

| Part | Amber from | Red from |
|---|---|---|
| Processor | 80 °C | 90 °C |
| Graphics | 78 °C | 87 °C |
| Motherboard | 60 °C | 75 °C |
| Memory stick | 55 °C | 70 °C |
| Drives | 10 °C below the drive's own warning temperature | the drive's own warning temperature |
| Drives that report no warning temperature | 65 °C | 75 °C |

A row takes the worst colour of its main temperature and its supporting
numbers.

### When a warning counts (Claude's call)

Each part has two levels: its **current** level, from the latest reading, and
its **sustained** level, which changes only after the current level has held
for 10 seconds.

| What | Follows |
|---|---|
| The colour of a row's numbers | current level, straight away |
| The overall status line | the worst sustained level across all parts (amber or red both count as "needs attention") |
| The tray icon colour | the same as the status line, so amber is visible with the window closed |
| The tray pop-up notification | sustained red only; not again for that part until its sustained level has returned to green |

So a two-second spike colours a number briefly but never changes the
headline or raises a notification.

## All-sensors view

Everything the engine reports, as a collapsible list grouped by part, each
line showing name, current, minimum and maximum. A search box filters by
name. No editing, no hiding of individual sensors in the first version.

## Tray icon

Closing the window minimises to the tray. The tray tooltip shows processor
and graphics temperatures. Right-click offers Open and Exit.

## Cores page (second stage)

Answers "are my cores running properly?" with:

- each core's current speed and load, laid out as a 16-cell grid split into
  the two chiplets;
- each chiplet's temperature (AMD reports temperature per chiplet, not per
  core);
- a count of hardware errors Windows has logged against the processor
  (WHEA-Logger events in the System log), with the core named where Windows
  gives it, over the last 30 days;
- a one-line verdict: "No processor errors logged" or "N errors, most recent
  on <date>".

## Drivers page (third stage)

Answers "is any driver causing problems?" with:

- devices Windows currently reports as faulty (Device Manager problem codes);
- drivers and services that logged errors in the System log in the last
  7 days, grouped and counted, most frequent first;
- crashes and unexpected shutdowns in the last 30 days, with the driver
  Windows blamed where its crash record names one;
- a one-line verdict at the top.

The verdict reports a problem only for a faulty device, a crash or an
unexpected shutdown. Errors in the System log are listed for information and
do not change the verdict, because a healthy Windows machine logs some every
week (Claude's call; to be revisited when this stage is planned).

## Stages and plans

Agreed with the user on 2026-12-06: the temperature screen is built first and
proven working, then the two later pages are added.

- **Stage 1 (the first plan):** main screen, all-sensors view, tray icon,
  settings, start with Windows. The window is built with a page switcher
  from the start (Temperatures only at first) so later pages slot in without
  reworking it.
- **Stage 2 (its own plan):** Cores page.
- **Stage 3 (its own plan):** Drivers page.

Stages 2 and 3 add a `PcMonitor.SystemHealth` project for reading the
Windows event log, device problem codes and crash records. It is not part of
stage 1.

## Structure

- `PcMonitor.Core` — plain logic, no hardware or window code: the sensor
  reading model, the rules that pick each part's main sensor, the colour
  limits, the warning timing. Fully unit-tested using made-up readings.
- `PcMonitor.Hardware` — the thin layer that talks to LibreHardwareMonitor
  and turns what it reports into the Core model.
- `PcMonitor.App` — the WPF window, tray icon and settings.
- `PcMonitor.Core.Tests` — tests for Core.

## Testing

Core logic is written test-first. The hardware layer cannot be unit-tested
meaningfully; it is checked by running on this machine and comparing against
`nvidia-smi` for the graphics card and against HWiNFO or the BIOS for the
rest.

The sensor test was a throwaway and is not in this repository. The build
starts from an empty solution.

## Sensor test on this machine

Run on 2026-12-06 with LibreHardwareMonitorLib 0.9.6, PawnIO 2.2.0 and
.NET SDK 10.0.404, as administrator. The engine recognises the board's sensor
chip (Nuvoton NCT6701D) and reads everything the main screen needs.

| Part | What it reads | What it does not |
|---|---|---|
| Motherboard | board temperature, 7 fan/pump headers (speed and %), 10 voltages | power-stage (VRM) temperature; two voltages are unlabelled |
| Processor | package temperature (Tctl/Tdie), both chiplet temperatures (CCD1, CCD2), per-core speed, effective speed, power and voltage, per-thread load, package power | a temperature for each individual core (AMD does not provide one) |
| Graphics (RTX 4060 Ti) | core and hot-spot temperature, load, memory use, power, both fans | nothing missing |
| Drives (all four) | temperature, the drive's own warning and critical temperatures, remaining life, spare capacity, power-on hours | nothing missing |
| Memory (all four sticks) | temperature per stick | — |

Sensor names the app depends on, exactly as the engine reports them:

- Motherboard → sub-hardware `Nuvoton NCT6701D` → Temperature `Motherboard`;
  Fan `AIO Pump`, `CPU Fan`, `Chassis Fan #1`–`#4`, `Water Pump` (reads 0,
  nothing connected).
- Cpu → Temperature `Core (Tctl/Tdie)`, `CCD1 (Tdie)`, `CCD2 (Tdie)`; Load
  `CPU Total`, `CPU Core #1`–`#32` (threads); Clock `Core #1`–`#16` and
  `Core #n (Effective)`; Power `Package`, `Core #n (SMU)`.
- GpuNvidia → Temperature `GPU Core`, `GPU Hot Spot`; Load `GPU Core`;
  Fan `GPU Fan 1`, `GPU Fan 2`.
- Storage (×4) → Temperature `Composite Temperature`, `Warning Temperature`,
  `Critical Temperature`; Level `Life`.
- Memory → Temperature `DIMM #0`–`#3`.

The built-in Radeon graphics (`GpuAmd`) also appears. It is left off the main
screen and shown only under "Show all sensors".

Changes to the design that follow from the test:

- **Motherboard row:** there is no power-stage temperature to show. The row
  shows the board temperature with the AIO pump speed and the warmest memory
  stick as its supporting numbers. A pump reading of 0 rpm turns the row red.
- **Drive limits:** each drive reports its own warning temperature (Lexar
  89 °C, Solidigm 76 °C). Amber starts 10 °C below the drive's own warning
  temperature and red starts at it. The fixed 65/75 °C limits are used only
  for a drive that does not report one.
- **Two identical Solidigm drives:** the app tells same-named drives apart by
  their Windows drive letter where it can find one, otherwise as #1 and #2.
- **Cores page:** threads are paired into their 16 cores for display; cores
  1–8 belong to chiplet 1 and 9–16 to chiplet 2.

## Left to the builder

- Exact window styling, within "small, dark, readable from across the desk".
- How the crash record is read on the Drivers page (best effort; if Windows
  does not name a driver, say so rather than guess).
- Settings file format and location.
