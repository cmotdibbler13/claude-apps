# PC Monitor Stage 1 (Temperature Screen) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A standalone Windows app that shows the main temperature of the processor, graphics card, motherboard and drives at a glance, with every other sensor hidden behind one button, plus a tray icon that warns only when something stays out of range.

**Architecture:** All decisions (which sensor is "the main one", colour limits, warning timing, wording) live in `PcMonitor.Core`, which has no hardware or window code and is built test-first against made-up readings. `PcMonitor.Hardware` is a thin adapter from LibreHardwareMonitor to the Core model. `PcMonitor.App` is a thin WPF shell that polls a Core `MonitorEngine` on a background loop and binds the result.

**Tech Stack:** C# / .NET 10 (SDK 10.0.404), WPF, WinForms `NotifyIcon` for the tray, `LibreHardwareMonitorLib` 0.9.6, PawnIO 2.2.0 driver (already installed), xUnit.

**Spec:** `docs/superpowers/specs/2026-12-06-pc-monitor-design.md`. Read its "Sensor test on this machine" section before Task 2 and Task 6; the sensor names there are exact.

## Global Constraints

- Read-only: the app never changes a fan, voltage, clock or any hardware setting.
- Stage 1 only. No Cores page, no Drivers page, no `PcMonitor.SystemHealth` project.
- Refresh every 2 seconds. Sustained-warning hold is 10 seconds.
- Colour limits (amber from / red from): Processor 80 / 90 °C; Graphics 78 / 87 °C; Motherboard 60 / 75 °C; Memory stick 55 / 70 °C; Drives amber at 10 °C below the drive's own warning temperature and red at it; drives with no warning temperature 65 / 75 °C.
- AIO pump reading 0 rpm turns the motherboard row red.
- The all-sensors view is collapsed every time the app starts. Never persist it open.
- The built-in Radeon graphics (`GpuAmd`) never appears on the main screen.
- The main screen shows only the four rows and their supporting numbers. Nothing else is added to it.
- `LibreHardwareMonitorLib` is pinned to 0.9.6.
- Number formatting uses the `en-GB` culture everywhere (tests depend on it).
- The installed app lives in `C:\Program Files\PC Monitor`, not a user-writable folder, because the start-with-Windows task runs it with administrator rights.

## Review Focus

1. **A sensor is missing or returns nothing** (USB drive unplugged, wake from sleep, a board the engine reads differently): the affected row shows "not available" in grey, is not a warning, and nothing crashes. → Task 2, test `Summarize_EmptySnapshot_GivesFourRowsAllNotAvailable`.
2. **Reading the hardware throws** (driver stopped, resume from sleep): the loop keeps running, the status line says "Sensors unavailable — retrying", the last rows stay on screen. → Task 4, test `Tick_WhenSourceThrows_ReturnsErrorFrameAndRecovers`.
3. **The settings file is corrupt, half-written, or has limits where amber is not below red**: defaults are used for whatever is invalid and the app starts normally. → Task 5, tests `Load_CorruptFile_ReturnsDefaults`, `Load_AmberNotBelowRed_UsesDefaultForThatLimit`.
4. **The user clicks No on the Windows approval prompt**: the app still opens, with a banner saying some sensors are unavailable and a button to restart as administrator. → Task 5, test `Decide_NotElevated_Relaunches`; Task 6 manual check.
5. **The app is launched while already running** (double-click, plus the sign-in task): the existing window comes to the front; no second copy polls the driver. → Task 6 manual check.

Also pinned by tests: a drive whose reported warning temperature is 0 or nonsense falls back to 65 / 75 (Task 2); `NaN` readings count as missing (Task 2); memory "limit" sensors are never mistaken for a stick's temperature (Task 2).

## File Structure

```
PcMonitor.slnx
.gitignore
src/PcMonitor.Core/
  Model.cs            HardwareKind, ReadingKind, HardwareInfo, SensorReading, Snapshot, ISensorSource
  Levels.cs           Level, Limit, Limits
  Rows.cs             PartId, Gauge, PartRow
  DriveNamer.cs       short, unique labels for drives
  Summarizer.cs       Snapshot -> the four PartRows
  GaugeFormatter.cs   Gauge -> display text
  RangeTracker.cs     min/max seen per key
  SustainTracker.cs   10-second sustained level
  HealthMonitor.cs    overall level, status text, newly-red parts
  MonitorEngine.cs    one Tick() = read + summarise + track; returns a Frame
  SampleData.cs       canned Whitebox-4 snapshot (tests and --demo)
  Settings.cs         Settings, SettingsStore
  Startup.cs          StartupDecision, StartupTaskXml
src/PcMonitor.Hardware/
  LhmSensorSource.cs  ISensorSource over LibreHardwareMonitor
  LhmMapper.cs        engine types -> Core kinds
src/PcMonitor.App/
  app.manifest, App.xaml(.cs), Program entry handling
  SingleInstance.cs, Elevation.cs, DumpCommand.cs
  MainWindow.xaml(.cs), MainViewModel.cs, RowViewModel.cs, SensorLineViewModel.cs
  Theme.xaml
  TrayIcon.cs, StartupTask.cs
tests/PcMonitor.Core.Tests/   one test file per Core file
scripts/install.ps1
README.md
```

---

### Task 1: Solution, model and colour limits

**Files:**
- Create: `PcMonitor.slnx`, `.gitignore` (`dotnet new gitignore`), `src/PcMonitor.Core/PcMonitor.Core.csproj` (`net10.0`, nullable enabled), `tests/PcMonitor.Core.Tests/PcMonitor.Core.Tests.csproj` (xUnit, references Core)
- Create: `src/PcMonitor.Core/Model.cs`, `src/PcMonitor.Core/Levels.cs`
- Test: `tests/PcMonitor.Core.Tests/LevelsTests.cs`

**Interfaces:**
- Produces (namespace `PcMonitor.Core`):

```csharp
public enum HardwareKind { Motherboard, Cpu, GpuNvidia, GpuOther, Storage, Memory, Other }
public enum ReadingKind { Temperature, Fan, Load, Voltage, Power, Clock, Control, Level, Other }
public sealed record HardwareInfo(string Id, HardwareKind Kind, string Name, string? ParentName = null, string? DriveLetters = null);
public sealed record SensorReading(string HardwareId, ReadingKind Kind, string Name, double? Value);
public sealed record Snapshot(DateTimeOffset Time, IReadOnlyList<HardwareInfo> Hardware, IReadOnlyList<SensorReading> Readings);
public interface ISensorSource : IDisposable { Snapshot Read(); }

public enum Level { None = 0, Green = 1, Amber = 2, Red = 3 }   // None = no value or no judgement
public sealed record Limit(double Amber, double Red) { public Level Classify(double? value); public bool IsValid { get; } }
public sealed record Limits {
    public Limit Cpu { get; init; } = new(80, 90);
    public Limit Gpu { get; init; } = new(78, 87);
    public Limit Motherboard { get; init; } = new(60, 75);
    public Limit Memory { get; init; } = new(55, 70);
    public Limit DriveFallback { get; init; } = new(65, 75);
    public double DriveAmberMargin { get; init; } = 10;
    public Limit ForDrive(double? warningTemperature);
}
```

A sub-device of the motherboard (the sensor chip) is a `HardwareInfo` with `Kind = Motherboard` and `ParentName` set to the board's name.

- [ ] **Step 1: Create the solution and both projects, add them to `PcMonitor.slnx`, run `dotnet build`.** Expected: build succeeds.

- [ ] **Step 2: Write the failing tests in `LevelsTests.cs`**

```csharp
[Theory]
[InlineData(79.9, Level.Green)] [InlineData(80.0, Level.Amber)]
[InlineData(89.9, Level.Amber)] [InlineData(90.0, Level.Red)]
public void Classify_Cpu(double v, Level expected) => Assert.Equal(expected, new Limits().Cpu.Classify(v));

[Fact] public void Classify_NullOrNaN_IsNone() {
    Assert.Equal(Level.None, new Limit(80, 90).Classify(null));
    Assert.Equal(Level.None, new Limit(80, 90).Classify(double.NaN));
}
[Fact] public void ForDrive_UsesDrivesOwnWarning() => Assert.Equal(new Limit(66, 76), new Limits().ForDrive(76));
[Fact] public void ForDrive_Lexar() => Assert.Equal(new Limit(79, 89), new Limits().ForDrive(89));
[Theory] [InlineData(null)] [InlineData(0.0)] [InlineData(-5.0)] [InlineData(10.0)] [InlineData(double.NaN)]
public void ForDrive_MissingOrNonsenseWarning_FallsBack(double? w) => Assert.Equal(new Limit(65, 75), new Limits().ForDrive(w));
[Fact] public void IsValid_RequiresAmberBelowRed() { Assert.True(new Limit(80, 90).IsValid); Assert.False(new Limit(90, 90).IsValid); Assert.False(new Limit(95, 90).IsValid); }
```

"Nonsense" for a drive warning temperature means: missing, `NaN`, or not above 40 °C.

- [ ] **Step 3: Run `dotnet test`.** Expected: FAIL (types not defined).
- [ ] **Step 4: Implement `Model.cs` and `Levels.cs` to the signatures above.**
- [ ] **Step 5: Run `dotnet test`.** Expected: PASS.
- [ ] **Step 6: Commit** — `git add -A && git commit -m "Add solution, sensor model and colour limits"`

---

### Task 2: Sample data, drive names, the four rows, and their text

**Files:**
- Create: `src/PcMonitor.Core/Rows.cs`, `SampleData.cs`, `DriveNamer.cs`, `Summarizer.cs`, `GaugeFormatter.cs`
- Test: `tests/PcMonitor.Core.Tests/DriveNamerTests.cs`, `SummarizerTests.cs`, `GaugeFormatterTests.cs`

**Interfaces:**
- Consumes: Task 1 types.
- Produces:

```csharp
public enum PartId { Processor, Graphics, Motherboard, Drives }
public sealed record Gauge(string Key, string Label, double? Value, string Unit, Level Level, double? Peak = null);
public sealed record PartRow(PartId Part, string Title, string Model, IReadOnlyList<Gauge> Main, IReadOnlyList<Gauge> Supporting, Level Level);

public static class SampleData { public static Snapshot Whitebox(DateTimeOffset time, bool hotCpu = false); }
public static class DriveNamer { public static IReadOnlyDictionary<string, string> Label(IEnumerable<HardwareInfo> drives); } // hardware Id -> label
public static class Summarizer { public static IReadOnlyList<PartRow> Summarize(Snapshot snapshot, Limits limits); }   // always 4 rows, PartId order
public static class GaugeFormatter { public static string Format(Gauge g); public static string FormatPeak(Gauge g); }
```

Gauge keys: `cpu.temp`, `cpu.load`, `gpu.temp`, `gpu.load`, `gpu.fans`, `board.temp`, `board.pump`, `board.memory`, `drive:{hardwareId}`. Units: `°C`, `%`, `rpm`. Row titles: `Processor`, `Graphics`, `Motherboard`, `Drives`.

`SampleData.Whitebox` contents (names exactly as the engine reports them):

| Hardware (Kind, Name) | Readings |
|---|---|
| Motherboard, `ASUS ROG CROSSHAIR X870E HERO` | none |
| Motherboard, `Nuvoton NCT6701D`, ParentName = the board | Temperature `Motherboard` 38; Fan `AIO Pump` 2242, `CPU Fan` 980, `Water Pump` 0; Voltage `+12V` 12.1 |
| Cpu, `AMD Ryzen 9 9950X3D` | Temperature `Core (Tctl/Tdie)` 63.4 (95 when `hotCpu`), `CCD1 (Tdie)` 57.5, `CCD2 (Tdie)` 51.4; Load `CPU Total` 13.8 |
| GpuNvidia, `NVIDIA GeForce RTX 4060 Ti` | Temperature `GPU Core` 56, `GPU Hot Spot` 71.7; Load `GPU Core` 0; Fan `GPU Fan 1` 0, `GPU Fan 2` 0 |
| GpuOther, `AMD Radeon(TM) Graphics` | Temperature `GPU VR SoC` 48 |
| Storage, `Lexar SSD NM790 4TB`, letters `F:` | Temperature `Composite Temperature` 59, `Temperature #1` 58.9, `Warning Temperature` 89, `Critical Temperature` 94; Level `Life` 99 |
| Storage, `SOLIDIGM SSDPFKNU020TZ`, letters `D:` | Temperature `Composite Temperature` 43, `Warning Temperature` 76, `Critical Temperature` 79 |
| Storage, `SOLIDIGM SSDPFKNU020TZ`, letters `E:` | Temperature `Composite Temperature` 46, `Warning Temperature` 76, `Critical Temperature` 79 |
| Storage, `Lexar SSD THOR PRO 1TB`, letters `C:` | Temperature `Composite Temperature` 43, `Warning Temperature` 89, `Critical Temperature` 94 |
| Memory ×4, `Crucial Technology - CP16G60C36U5W.M8D1 (#0)` etc. | Temperature `DIMM #0` 39.5 (`#1` 38.25, `#2` 37.75, `#3` 36.75), plus on each: `Thermal Sensor High Limit` 55, `Thermal Sensor Critical High Limit` 85 |

The drive letters in the sample are illustrative.

**Rules the tests pin:**

- **Processor:** main = Cpu Temperature `Core (Tctl/Tdie)`, limit `Cpu`. Supporting = Load `CPU Total` (`cpu.load`, label `load`, Level None).
- **Graphics:** uses `GpuNvidia` hardware only. Main = Temperature `GPU Core`, limit `Gpu`. Supporting = Load `GPU Core` (`gpu.load`, label `load`), and `gpu.fans` = the highest of the Fan readings (label `fans`, Level None).
- **Motherboard:** readings from every `Motherboard`-kind hardware. Main = Temperature `Motherboard`, limit `Motherboard`. Supporting = Fan `AIO Pump` (`board.pump`, label `pump`; Red when 0, Green when above 0, None when missing) and `board.memory` = the highest Memory Temperature whose name matches `^DIMM #\d+$` (label `memory`, limit `Memory`). Model = the name of the Motherboard hardware with no `ParentName`.
- **Drives:** one main gauge per `Storage` hardware, labelled by `DriveNamer`, ordered by label. Value = `Composite Temperature`; if absent, the highest Temperature reading whose name does not contain `Warning` or `Critical`. Limit = `limits.ForDrive(Warning Temperature)`. No supporting gauges. Model is empty.
- A row's `Level` is the highest Level among its gauges.
- **DriveNamer:** brand = first word, first letter upper-case and the rest lower-case; capacity = the last word matching `^\d+(TB|GB)$` if any; label = `Brand Capacity` or just `Brand`. If two drives get the same label, each gets ` (D:)` from `DriveLetters`, or ` #1`, ` #2` (in input order) when letters are missing.
- **GaugeFormatter** (`en-GB`): null value → `not available`. `°C` → rounded whole, `63 °C`. `%` → `14%`. `rpm` → `2,242 rpm`. `gpu.fans` at 0 → `fans off`. Supporting gauges are prefixed with their label (`load 14%`, `pump 2,242 rpm`, `memory 40 °C`); main gauges with a non-empty label are prefixed too (`Lexar 1TB 43 °C`). `FormatPeak` → `max 71 °C`, or empty when `Peak` is null.

- [ ] **Step 1: Write the failing tests**

```csharp
// DriveNamerTests
[Fact] public void Label_Whitebox() {
    var labels = DriveNamer.Label(SampleData.Whitebox(T0).Hardware.Where(h => h.Kind == HardwareKind.Storage));
    Assert.Equal(new[] { "Lexar 1TB", "Lexar 4TB", "Solidigm (D:)", "Solidigm (E:)" }, labels.Values.OrderBy(x => x));
}
[Fact] public void Label_IdenticalDrivesWithoutLetters_AreNumbered() // two "SOLIDIGM SSDPFKNU020TZ", DriveLetters null -> "Solidigm #1", "Solidigm #2"

// SummarizerTests  (rows = Summarizer.Summarize(SampleData.Whitebox(T0), new Limits()))
[Fact] public void Summarize_Whitebox_Processor()   // Main[0]: cpu.temp 63.4 Green; Supporting[0]: cpu.load 13.8; Model "AMD Ryzen 9 9950X3D"; row Green
[Fact] public void Summarize_Whitebox_Graphics()    // gpu.temp 56 Green; gpu.load 0; gpu.fans 0; Model "NVIDIA GeForce RTX 4060 Ti"
[Fact] public void Summarize_Whitebox_Motherboard() // board.temp 38 Green; board.pump 2242 Green; board.memory 39.5 Green; Model "ASUS ROG CROSSHAIR X870E HERO"
[Fact] public void Summarize_Whitebox_Drives()      // labels in order Lexar 1TB 43, Lexar 4TB 59, Solidigm (D:) 43, Solidigm (E:) 46; all Green
[Fact] public void Summarize_HotCpu_RowIsRed()      // Whitebox(T0, hotCpu: true) -> Processor row Level Red
[Fact] public void Summarize_SolidigmAt66_IsAmber_At76_IsRed()
[Fact] public void Summarize_PumpAtZero_MotherboardRowIsRed()
[Fact] public void Summarize_PumpMissing_PumpGaugeIsNoneAndRowStaysGreen()
[Fact] public void Summarize_MemoryIgnoresLimitSensors()        // board.memory is 39.5, never 55 or 85
[Fact] public void Summarize_RadeonIsIgnored()                  // remove the GpuNvidia hardware -> Graphics main Value null, Level None
[Fact] public void Summarize_DriveWithoutComposite_UsesHighestRealTemperature()
[Fact] public void Summarize_NaNReading_IsTreatedAsMissing()
[Fact] public void Summarize_EmptySnapshot_GivesFourRowsAllNotAvailable() // 4 rows, PartId order, every row Level None, Drives row has zero gauges

// GaugeFormatterTests
[Theory]
[InlineData("cpu.temp", "", 63.4, "°C", "63 °C")]
[InlineData("cpu.load", "load", 13.8, "%", "load 14%")]
[InlineData("board.pump", "pump", 2242.0, "rpm", "pump 2,242 rpm")]
[InlineData("gpu.fans", "fans", 0.0, "rpm", "fans off")]
[InlineData("gpu.fans", "fans", 1200.0, "rpm", "fans 1,200 rpm")]
[InlineData("drive:x", "Lexar 1TB", 43.0, "°C", "Lexar 1TB 43 °C")]
public void Format(string key, string label, double value, string unit, string expected)
[Fact] public void Format_NullValue() // Gauge("cpu.temp","",null,"°C",Level.None) -> "not available"; with label "pump" -> "pump not available"
[Fact] public void FormatPeak()       // Peak 71.2 -> "max 71 °C"; Peak null -> ""
```

Write each named test with the assertions in its comment.

- [ ] **Step 2: Run `dotnet test`.** Expected: FAIL (types not defined).
- [ ] **Step 3: Implement `Rows.cs`, `SampleData.cs`, `DriveNamer.cs`, `Summarizer.cs`, `GaugeFormatter.cs` to the signatures and rules above.**
- [ ] **Step 4: Run `dotnet test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add row summary, drive naming and display text"`

---

### Task 3: Tracking over time — peaks, sustained level, status line

**Files:**
- Create: `src/PcMonitor.Core/RangeTracker.cs`, `SustainTracker.cs`, `HealthMonitor.cs`
- Test: `tests/PcMonitor.Core.Tests/RangeTrackerTests.cs`, `SustainTrackerTests.cs`, `HealthMonitorTests.cs`

**Interfaces:**
- Consumes: `Level`, `PartId`, `PartRow`.
- Produces:

```csharp
public readonly record struct ValueRange(double? Min, double? Max);
public sealed class RangeTracker { public ValueRange Observe(string key, double? value); }   // null/NaN leaves the range unchanged

public sealed class SustainTracker(TimeSpan hold) { public Level Sustained { get; } public Level Update(Level current, DateTimeOffset now); }

public sealed record HealthState(Level Overall, string StatusText, IReadOnlyList<PartId> NewlyRed);
public sealed class HealthMonitor(TimeSpan hold) { public HealthState Update(IReadOnlyList<PartRow> rows, DateTimeOffset now); }
```

**SustainTracker algorithm** (not determined by the signature): keep timestamped samples. The first `Update` sets `Sustained` to that level. On each later `Update`, consider the levels of every sample newer than `now − hold`, plus the most recent sample at or before `now − hold`. If no sample exists at or before `now − hold`, `Sustained` is unchanged. Otherwise let `lo` and `hi` be the lowest and highest of those levels: if `lo > Sustained` then `Sustained = lo`; else if `hi < Sustained` then `Sustained = hi`. Discard samples older than the one used as the anchor.

**HealthMonitor rules:** one `SustainTracker` per `PartId`, fed the row's `Level`. `Overall` = the highest sustained level. `StatusText`:

- every part None → `No sensors available`
- Overall Green → `All normal`
- otherwise list the titles of parts whose sustained level is Amber or Red, in PartId order: `Processor needs attention`; `Processor and Drives need attention`; `Processor, Graphics and Drives need attention`.

`NewlyRed` contains a part on the update where its sustained level becomes Red, and not again until its sustained level has been Green or None.

- [ ] **Step 1: Write the failing tests** (ticks every 2 s from `T0`, `hold` = 10 s)

```csharp
// RangeTrackerTests
[Fact] public void Observe_TracksMinAndMaxPerKey()      // a: 5, 9, 3 -> (3, 9); b independent
[Fact] public void Observe_NullOrNaN_LeavesRangeAlone()

// SustainTrackerTests
[Fact] public void FirstUpdate_SeedsSustained()                     // Update(Green, T0) -> Green
[Fact] public void Spike_DoesNotChangeSustained()                   // Green@0, Red@2, Green@4..14 -> always Green
[Fact] public void RedHeldForTenSeconds_BecomesRed()                // Green@0, Red@2..10 -> Green at 10; Red@12 -> Red
[Fact] public void FlickerBetweenAmberAndRed_SettlesOnAmber()       // Green@0, then Amber/Red alternating @2..12 -> Amber at 12
[Fact] public void Recovery_StepsDownOnlyAfterHold()                // sustained Red; Green@t..t+8 -> Red; Green@t+10 -> Green
[Fact] public void IrregularTicks_UseTheAnchorSample()              // Green@0, Red@1, Red@11 -> Red at 11 (sample @1 is the anchor)

// HealthMonitorTests (rows built with a helper that sets each row's Level)
[Fact] public void AllGreen_SaysAllNormal()
[Fact] public void AllNone_SaysNoSensorsAvailable()
[Fact] public void AmberCountsAsNeedsAttention()                    // Processor Amber for 12 s -> "Processor needs attention", Overall Amber, NewlyRed empty
[Fact] public void TwoParts_AreJoinedWithAnd()                      // "Processor and Drives need attention"
[Fact] public void ThreeParts_UseCommaThenAnd()                     // "Processor, Graphics and Drives need attention"
[Fact] public void NewlyRed_FiresOnce_ThenRearmsAfterGreen()        // Red sustained -> [Processor]; next ticks -> []; Amber sustained then Red again -> []; Green sustained then Red sustained -> [Processor]
[Fact] public void MomentaryRed_NeverChangesStatusOrNotifies()
```

- [ ] **Step 2: Run `dotnet test`.** Expected: FAIL.
- [ ] **Step 3: Implement the three classes.**
- [ ] **Step 4: Run `dotnet test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add peak tracking, sustained levels and status line"`

---

### Task 4: MonitorEngine — one tick

**Files:**
- Create: `src/PcMonitor.Core/MonitorEngine.cs`
- Test: `tests/PcMonitor.Core.Tests/MonitorEngineTests.cs`

**Interfaces:**
- Consumes: everything from Tasks 1–3.
- Produces:

```csharp
public sealed record SensorLine(string Group, string Hardware, ReadingKind Kind, string Name, double? Value, double? Min, double? Max);
public sealed record Frame(IReadOnlyList<PartRow> Rows, IReadOnlyList<SensorLine> AllSensors, Level Overall, string StatusText, IReadOnlyList<PartId> NewlyRed, string? Error);
public sealed class MonitorEngine(ISensorSource source, Limits limits, TimeSpan hold) { public Frame Tick(DateTimeOffset now); }
```

Rules:

- `Tick` reads a snapshot, summarises it, fills each gauge's `Peak` from a `RangeTracker` keyed by `Gauge.Key`, updates the `HealthMonitor`, and builds `AllSensors` from every reading (min/max from a second `RangeTracker` keyed by hardware Id + kind + name).
- `SensorLine.Group` by hardware kind: `Processor`, `Graphics` (both GPU kinds), `Motherboard`, `Drives`, `Memory`, `Other`. `SensorLine.Hardware` is the hardware name, with the `DriveNamer` label for drives. Lines are ordered by group in that order, then hardware, then kind, then name.
- If `source.Read()` throws, `Tick` does not throw: it returns the previous frame's `Rows` and `AllSensors` (empty lists if there is none), `Overall` unchanged, `StatusText` = `Sensors unavailable — retrying`, `NewlyRed` empty, `Error` = the exception message. The next successful tick returns to normal.

- [ ] **Step 1: Write the failing tests** (use a `FakeSource` in the test project whose `Next` snapshot or exception can be set)

```csharp
[Fact] public void Tick_Whitebox_ReturnsFourRowsAndAllNormal()
[Fact] public void Tick_FillsPeak()                 // cpu 63.4 then 71.2 then 60 -> cpu.temp Peak 71.2 on the third frame
[Fact] public void Tick_AllSensors_IncludesRadeonUnderGraphics_AndMinMax()
[Fact] public void Tick_AllSensors_DrivesUseShortLabels()   // Hardware == "Solidigm (D:)"
[Fact] public void Tick_HotCpuHeld_ReportsNewlyRedOnce()    // hotCpu snapshots every 2 s -> NewlyRed == [Processor] exactly once, StatusText "Processor needs attention"
[Fact] public void Tick_WhenSourceThrows_ReturnsErrorFrameAndRecovers()
[Fact] public void Tick_WhenFirstReadThrows_ReturnsEmptyFrameWithError()
```

- [ ] **Step 2: Run `dotnet test`.** Expected: FAIL.
- [ ] **Step 3: Implement `MonitorEngine`.**
- [ ] **Step 4: Run `dotnet test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add MonitorEngine"`

---

### Task 5: Settings file and start-up decisions

**Files:**
- Create: `src/PcMonitor.Core/Settings.cs`, `src/PcMonitor.Core/Startup.cs`
- Test: `tests/PcMonitor.Core.Tests/SettingsStoreTests.cs`, `StartupTests.cs`

**Interfaces:**
- Produces:

```csharp
public sealed record Settings { public Limits Limits { get; init; } = new(); public int RefreshSeconds { get; init; } = 2; public int HoldSeconds { get; init; } = 10; }
public static class SettingsStore {
    public static string DefaultPath { get; }                 // %AppData%\PC Monitor\settings.json
    public static Settings Load(string path);                 // never throws
    public static void Save(string path, Settings settings);  // indented JSON, creates the folder
}

public enum StartupAction { RunNormal, RelaunchElevated, RunLimited, RunDemo, Dump }
public sealed record StartupPlan(StartupAction Action, bool StartInTray = false, string? DumpPath = null, bool DemoHot = false);
public static class StartupDecision { public static StartupPlan Decide(string[] args, bool isElevated); }
public static class StartupTaskXml { public const string TaskName = "PC Monitor"; public static string Build(string exePath, string userId); }
```

Rules:

- `Load`: missing file, unreadable file or invalid JSON → `new Settings()`. A `Limit` that is not `IsValid`, or a negative `DriveAmberMargin`, is replaced by its default; the other limits are kept. `RefreshSeconds` outside 1–60 → 2. `HoldSeconds` outside 0–300 → 10. On first run (file missing) the app saves the defaults so there is a file to edit.
- `Decide` (arguments are case-insensitive): `--dump <path>` → `Dump` with that path (whatever the elevation). `--demo` → `RunDemo`; `--demo-hot` → `RunDemo` with `DemoHot`. Otherwise elevated → `RunNormal`; not elevated with `--no-elevate` → `RunLimited`; not elevated → `RelaunchElevated`. `--tray` sets `StartInTray` on any action.
- `StartupTaskXml.Build` returns a Task Scheduler 1.2 task definition: a `LogonTrigger` for `userId`; a principal with that `UserId`, `LogonType` `InteractiveToken`, `RunLevel` `HighestAvailable`; settings `ExecutionTimeLimit` `PT0S` (the default of 72 hours would close the app after three days), `DisallowStartIfOnBatteries` false, `StopIfGoingOnBatteries` false, `MultipleInstancesPolicy` `IgnoreNew`; one `Exec` action with `Command` = `exePath` and `Arguments` = `--tray`. `exePath` and `userId` are XML-escaped.

- [ ] **Step 1: Write the failing tests**

```csharp
// SettingsStoreTests (temp folder per test)
[Fact] public void Load_MissingFile_ReturnsDefaults()
[Fact] public void Load_CorruptFile_ReturnsDefaults()                    // file contains "{ not json"
[Fact] public void SaveThenLoad_RoundTrips()                             // Cpu = (70, 85) survives
[Fact] public void Load_AmberNotBelowRed_UsesDefaultForThatLimit()       // Cpu (95, 90) -> (80, 90); Gpu (70, 80) kept
[Fact] public void Load_PartialFile_FillsTheRestWithDefaults()           // only {"Limits":{"Gpu":{"Amber":70,"Red":80}}}
[Fact] public void Load_SillyRefresh_UsesTwoSeconds()                    // 0 and 999 -> 2

// StartupTests
[Fact] public void Decide_Elevated_RunsNormal()
[Fact] public void Decide_NotElevated_Relaunches()
[Fact] public void Decide_NotElevatedWithNoElevate_RunsLimited()
[Fact] public void Decide_Demo_NeverElevates()                           // ["--demo"], false -> RunDemo; ["--DEMO-HOT"], false -> RunDemo, DemoHot
[Fact] public void Decide_Dump_CarriesPath()                             // ["--dump", "C:\\x.txt"] -> Dump, DumpPath
[Fact] public void Decide_Tray_SetsStartInTray()
[Fact] public void Build_ContainsTheSettingsThatMatter()                 // parses as XML; contains HighestAvailable, PT0S, --tray, the exe path, the user id
[Fact] public void Build_EscapesAmpersandInPath()                        // "C:\\A&B\\x.exe" -> result parses as XML and Command round-trips
```

- [ ] **Step 2: Run `dotnet test`.** Expected: FAIL.
- [ ] **Step 3: Implement `Settings.cs` and `Startup.cs`.**
- [ ] **Step 4: Run `dotnet test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add settings file and start-up decisions"`

---

### Task 6: Hardware adapter and app entry point

**Files:**
- Create: `src/PcMonitor.Hardware/PcMonitor.Hardware.csproj` (`net10.0-windows`, references Core, `LibreHardwareMonitorLib` 0.9.6), `LhmSensorSource.cs`, `LhmMapper.cs`
- Create: `src/PcMonitor.App/PcMonitor.App.csproj` (`net10.0-windows`, `WinExe`, `UseWPF` and `UseWindowsForms` true, `AssemblyName` `PcMonitor`, references Core and Hardware), `app.manifest` (`asInvoker`, per-monitor-v2 DPI aware), `App.xaml`, `App.xaml.cs`, `SingleInstance.cs`, `Elevation.cs`, `DumpCommand.cs`

**Interfaces:**
- Consumes: `ISensorSource`, `Snapshot`, `StartupDecision`, `SampleData`, `MonitorEngine`, `Settings`, `SettingsStore`, `Summarizer`, `GaugeFormatter`.
- Produces:

```csharp
// PcMonitor.Hardware
public sealed class LhmSensorSource : ISensorSource { public LhmSensorSource(); public Snapshot Read(); public void Dispose(); }

// PcMonitor.App
internal sealed class DemoSensorSource(bool hot) : ISensorSource   // returns SampleData.Whitebox(DateTimeOffset.Now, hot)
internal static class Elevation { public static bool IsElevated { get; } public static bool TryRelaunchElevated(string[] args); } // false when the prompt is declined
internal sealed class SingleInstance : IDisposable { public static SingleInstance? TryAcquire(); public event Action? ShowRequested; public static void SignalExisting(); }
// App exposes to the window: MonitorEngine Engine, Settings Settings, bool IsLimited, bool StartInTray
```

Decisions:

- `LhmSensorSource` opens a `Computer` with CPU, GPU, motherboard, storage and memory enabled. `Read()` updates every hardware item and its sub-hardware, then maps. Hardware Id = the engine's `Identifier` string. Values that are null or `NaN` map to null.
- `LhmMapper`: `Motherboard` and `SuperIO` → `Motherboard`; `Cpu` → `Cpu`; `GpuNvidia` → `GpuNvidia`; `GpuAmd`, `GpuIntel` → `GpuOther`; `Storage` → `Storage`; `Memory` → `Memory`; anything else → `Other`. Sensor types `Temperature`, `Fan`, `Load`, `Voltage`, `Power`, `Clock`, `Control`, `Level` map to the same-named `ReadingKind`; anything else → `Other`. Sub-hardware gets `ParentName` = its parent's name.
- `DriveLetters`: from the engine's storage hardware if it exposes the logical drives (check `AbstractStorage.DriveInfos` in 0.9.6); format `C:` or `D: E:`. If the engine does not expose them, leave null — the labels then fall back to `#1`, `#2`.
- `App` start-up order: `StartupDecision.Decide(args, Elevation.IsElevated)` first.
  - `Dump`: build `LhmSensorSource`, read twice 1.5 s apart, write to `DumpPath` the four rows via `GaugeFormatter` followed by one tab-separated line per reading (`kind`, `hardware`, `name`, `value`), exit. No window, no single-instance check.
  - `RelaunchElevated`: call `Elevation.TryRelaunchElevated(args)`; on success exit; if declined continue as `RunLimited`.
  - Before showing any window: `SingleInstance.TryAcquire()` (named mutex `PcMonitor.SingleInstance`, named event `PcMonitor.Show`). If another copy holds it, `SignalExisting()` and exit.
  - `RunDemo` uses `DemoSensorSource`; the other run modes use `LhmSensorSource`. If constructing `LhmSensorSource` throws, show the window anyway with a source whose `Read()` rethrows that error (the engine then reports "Sensors unavailable — retrying").
  - Load settings from `SettingsStore.DefaultPath` (save defaults if the file is missing), build `MonitorEngine(source, settings.Limits, TimeSpan.FromSeconds(settings.HoldSeconds))`.
- For this task the window is an empty placeholder `MainWindow` titled `PC Monitor`; Task 7 fills it.
- Unhandled exceptions are written to `%AppData%\PC Monitor\error.log` and shown once in a message box.

- [ ] **Step 1: Create both projects, add to the solution, implement the adapter and the entry point. `dotnet build`.** Expected: build succeeds, existing tests still pass.

- [ ] **Step 2: Verify the dump against real hardware.** Run from PowerShell (Windows asks for approval; the user must click Yes):

```powershell
Start-Process "src\PcMonitor.App\bin\Debug\net10.0-windows\PcMonitor.exe" -ArgumentList '--dump',"$env:TEMP\pcmonitor-dump.txt" -Verb RunAs -Wait; Get-Content "$env:TEMP\pcmonitor-dump.txt" -TotalCount 12
```

Expected: four rows with real numbers and no `not available` — a processor temperature, a graphics temperature within 3 °C of `nvidia-smi --query-gpu=temperature.gpu --format=csv`, a motherboard temperature with a pump speed above 0 and a memory temperature, and four drives. Note whether the two Solidigm drives show drive letters or `#1` / `#2`.

- [ ] **Step 3: Verify single instance and the declined prompt.** Run `PcMonitor.exe --demo` twice: the second exits and the first window comes to the front. Run `PcMonitor.exe --no-elevate`: a window opens without an approval prompt.

- [ ] **Step 4: Commit** — `git commit -m "Add hardware adapter and app entry point"`

---

### Task 7: Main window

**Files:**
- Create: `src/PcMonitor.App/Theme.xaml`, `MainViewModel.cs`, `RowViewModel.cs`, `SensorLineViewModel.cs`
- Modify: `src/PcMonitor.App/MainWindow.xaml`, `MainWindow.xaml.cs`, `App.xaml` (merge `Theme.xaml`)

**Interfaces:**
- Consumes: `App.Engine`, `App.Settings`, `App.IsLimited`, `Frame`, `PartRow`, `Gauge`, `SensorLine`, `GaugeFormatter`, `Level`.
- Produces: `MainViewModel` with `event Action<Frame>? FrameApplied` (raised on the UI thread after each frame; Task 8's tray icon subscribes), `void Start()`, `void Stop()`.

Decisions:

- **Polling:** a background loop (`PeriodicTimer`, `Settings.RefreshSeconds`) calls `Engine.Tick(DateTimeOffset.Now)` off the UI thread and posts the `Frame` to the dispatcher. One tick at a time; a slow read delays the next tick rather than overlapping it. The first tick runs immediately on start.
- **Layout, top to bottom:**
  1. Header: `PC Monitor` on the left; on the right a coloured dot and `Frame.StatusText`. Dot colour follows `Frame.Overall` (grey for None).
  2. Page switcher: a horizontal list bound to a `Pages` collection that holds one entry, `Temperatures`. Later stages add entries; do not hide it.
  3. If `App.IsLimited`: a banner reading `Running without administrator rights — some sensors are unavailable.` with a `Restart as administrator` button (calls `Elevation.TryRelaunchElevated`, exits on success).
  4. The four rows. Processor, Graphics and Motherboard: title, model, main temperature in large text coloured by its level, `FormatPeak` in small grey text beside it, then the supporting numbers each coloured by their own level (default text colour for None). Drives: title, then one chip per drive showing `GaugeFormatter.Format`, coloured by level, with `FormatPeak` in its tooltip. A null main value shows `not available` in grey.
  5. A `Show all sensors` toggle button, right-aligned. Its text becomes `Hide all sensors` when open.
  6. When open: a search box and a list of `Frame.AllSensors` grouped by `Group` then `Hardware` in collapsible sections, columns name / current / min / max. The search box filters by sensor name or hardware name, case-insensitive. Values are formatted by `ReadingKind`: Temperature `0.# °C`, Fan `N0 rpm`, Load / Control / Level `0.# %`, Voltage `0.### V`, Power `0.# W`, Clock `N0 MHz`, Other `0.##`.
- **Updating the list:** update existing line view-models in place by key (hardware + kind + name); add and remove only when the set changes. Rebuilding the list every 2 seconds would reset scrolling and collapsed sections.
- **Window:** dark theme, fixed width about 620, height sized to content when the list is closed and 720 with the list open (resizable vertically then). The all-sensors view starts closed on every launch. Colours: green `#3FB950`, amber `#D29922`, red `#F85149`, grey `#8B949E`, background `#0D1117`, panel `#161B22`, text `#E6EDF3`.
- Model names are shown as the engine reports them, except these tidy-ups: remove a leading `AMD ` or `NVIDIA GeForce ` or `ASUS `, and a trailing ` 16-Core Processor`.

- [ ] **Step 1: Build the view-models and the window.** `dotnet build`. Expected: succeeds.

- [ ] **Step 2: Verify in demo mode.** Run `PcMonitor.exe --demo`. Expected: header `● All normal` in green; Processor `63 °C` with `load 14%`; Graphics `56 °C` with `load 0%` and `fans off`; Motherboard `38 °C` with `pump 2,242 rpm` and `memory 40 °C`; drives `Lexar 1TB 43 °C`, `Lexar 4TB 59 °C`, `Solidigm (D:) 43 °C`, `Solidigm (E:) 46 °C`. The all-sensors list is closed. Take a screenshot.

- [ ] **Step 3: Verify the list and the warning path.** Click `Show all sensors`: groups Processor, Graphics, Motherboard, Drives, Memory appear; typing `dimm` leaves four lines; collapse a group and confirm it stays collapsed across refreshes. Close the app and run `PcMonitor.exe --demo-hot`: the processor temperature is red at once, and the header changes to `Processor needs attention` in red after about 10 seconds, not before. Close and reopen: the list is closed again.

- [ ] **Step 4: Commit** — `git commit -m "Add main window"`

---

### Task 8: Tray icon, notification and start with Windows

**Files:**
- Create: `src/PcMonitor.App/TrayIcon.cs`, `src/PcMonitor.App/StartupTask.cs`
- Modify: `src/PcMonitor.App/App.xaml.cs`, `MainWindow.xaml.cs`

**Interfaces:**
- Consumes: `MainViewModel.FrameApplied`, `Frame`, `StartupTaskXml`, `SingleInstance.ShowRequested`, `App.StartInTray`, `App.IsLimited`.
- Produces:

```csharp
internal sealed class TrayIcon : IDisposable { public TrayIcon(Action open, Action exit); public void Apply(Frame frame); }
internal static class StartupTask { public static bool IsEnabled(); public static bool Enable(string exePath); public static bool Disable(); }
```

Decisions:

- The tray icon is a filled circle drawn at run time in the colour of `Frame.Overall` (grey for None), redrawn only when the level changes. Dispose the previous icon handle each time.
- Tooltip: `Processor 63 °C · Graphics 56 °C` (63-character limit; `not available` becomes `–`).
- Notification on each part in `Frame.NewlyRed`: title `PC Monitor`, text `{Title} has stayed in the red for 10 seconds.` (use the configured hold seconds), warning icon.
- Left-click or double-click opens the window. Right-click menu: `Open`, `Start with Windows` (checkable), `Exit`.
- Closing the window (X) hides it to the tray; polling continues. `Exit` stops polling, disposes the sensor source and the tray icon, and shuts down. `SingleInstance.ShowRequested` shows and activates the window.
- `App.StartInTray` (the `--tray` argument): start with the window hidden.
- `StartupTask` runs `schtasks.exe` hidden: `IsEnabled` = `/Query /TN "PC Monitor"` exits 0. `Enable` writes `StartupTaskXml.Build(exePath, current user as DOMAIN\name)` to a temp file as UTF-16 and runs `/Create /TN "PC Monitor" /XML <file> /F`. `Disable` runs `/Delete /TN "PC Monitor" /F`. `Start with Windows` is disabled (greyed) when `App.IsLimited` or in demo mode, because creating the task needs administrator rights. `exePath` is the running executable's path.

- [ ] **Step 1: Implement and wire up.** `dotnet build`. Expected: succeeds; `dotnet test` still passes.
- [ ] **Step 2: Verify in demo mode.** `PcMonitor.exe --demo`: a green dot in the tray with the tooltip above; X hides the window and the process keeps running; clicking the tray icon brings it back; launching a second copy brings it back; `Exit` ends the process (check Task Manager). `PcMonitor.exe --demo-hot`: the tray dot turns red and one notification appears after about 10 seconds, and no second one follows. `PcMonitor.exe --demo --tray`: no window appears, only the tray icon.
- [ ] **Step 3: Commit** — `git commit -m "Add tray icon, notification and start with Windows"`

---

### Task 9: Install, real-hardware check, README

**Files:**
- Create: `scripts/install.ps1`, `README.md`

**Interfaces:**
- Consumes: the finished app.

Decisions:

- `install.ps1` relaunches itself elevated if needed, then: stops a running `PcMonitor` process; runs `dotnet publish src/PcMonitor.App -c Release -r win-x64 --self-contained false -o "C:\Program Files\PC Monitor"`; creates a Start Menu shortcut `PC Monitor` for all users pointing at `C:\Program Files\PC Monitor\PcMonitor.exe`; if the `PC Monitor` scheduled task exists, re-creates it so it points at the installed path; prints the installed version. It does not install PawnIO or .NET; it checks for the `PawnIO` driver service and prints a clear message with `winget install namazso.PawnIO` if it is missing.
- `README.md`, written for the user rather than a developer: what the app shows, what the colours mean and the limits, how to change a limit in `%AppData%\PC Monitor\settings.json`, that it needs administrator rights and why, how to turn on Start with Windows, how to reinstall after a change (`scripts\install.ps1`), and that the Cores and Drivers pages are later stages.

- [ ] **Step 1: Write `install.ps1` and run it** (one approval prompt). Expected: `C:\Program Files\PC Monitor\PcMonitor.exe` exists and the Start Menu shortcut launches it.

- [ ] **Step 2: Real-hardware check.** Launch from the Start Menu and approve the prompt. Expected: no banner; all four rows show real values; the graphics temperature is within 3 °C of `nvidia-smi`; `Show all sensors` lists the seven fan headers and the voltages under Motherboard and all four memory sticks. Leave it running for 5 minutes and confirm the process's memory use is steady (compare two readings of `(Get-Process PcMonitor).WorkingSet64`). Take a screenshot.

- [ ] **Step 3: Start-with-Windows check.** Tick `Start with Windows` in the tray menu. Run `schtasks /Query /TN "PC Monitor" /XML` and confirm `HighestAvailable`, `PT0S` and the Program Files path. Run `schtasks /Run /TN "PC Monitor"` after exiting the app: it starts in the tray with no approval prompt. Leave the setting as the user chooses.

- [ ] **Step 4: Write `README.md`. Commit** — `git commit -m "Add installer script and README"`
