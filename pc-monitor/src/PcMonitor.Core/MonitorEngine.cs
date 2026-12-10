namespace PcMonitor.Core;

/// <summary>One line of the "all sensors" list.</summary>
public sealed record SensorLine(
    string Group,
    string Hardware,
    ReadingKind Kind,
    string Name,
    double? Value,
    double? Min,
    double? Max);

/// <summary>Everything the screen needs after one refresh.</summary>
public sealed record Frame(
    IReadOnlyList<PartRow> Rows,
    IReadOnlyList<SensorLine> AllSensors,
    Level Overall,
    string StatusText,
    IReadOnlyList<PartId> NewlyRed,
    string? Error);

/// <summary>One Tick = read the sensors, summarise them, and update what is tracked over time.</summary>
public sealed class MonitorEngine(ISensorSource source, Limits limits, TimeSpan hold)
{
    public const string UnavailableText = "Sensors unavailable — retrying";

    /// <summary>After this many failed reads in a row the old numbers are no longer shown.</summary>
    public const int FailuresBeforeBlank = 3;

    private static readonly string[] GroupOrder = ["Processor", "Graphics", "Motherboard", "Drives", "Memory", "Other"];

    private readonly HealthMonitor _health = new(hold);
    private readonly RangeTracker _peaks = new();
    private readonly RangeTracker _ranges = new();
    private Frame _last = new([], [], Level.None, UnavailableText, [], null);
    private int _failures;

    /// <summary>
    /// Never throws. One or two failed reads return the previous rows with Error set. From the third
    /// in a row the rows read "not available" and the overall level is None: a monitor that cannot
    /// see must not go on looking healthy.
    /// </summary>
    public Frame Tick(DateTimeOffset now)
    {
        Snapshot snapshot;
        try
        {
            snapshot = source.Read();
        }
        catch (Exception ex)
        {
            _failures++;
            if (_failures < FailuresBeforeBlank)
                return _last with { StatusText = UnavailableText, NewlyRed = [], Error = ex.Message };

            var blank = Summarizer.Summarize(new Snapshot(now, [], []), limits).Select(WithPeaks).ToList();
            return new Frame(blank, [], Level.None, UnavailableText, [], ex.Message);
        }

        _failures = 0;

        var rows = Summarizer.Summarize(snapshot, limits).Select(WithPeaks).ToList();
        var health = _health.Update(rows, now);

        _last = new Frame(rows, AllSensors(snapshot), health.Overall, health.StatusText, health.NewlyRed, null);
        return _last;
    }

    private PartRow WithPeaks(PartRow row) => row with
    {
        Main = row.Main.Select(WithPeak).ToList(),
        Supporting = row.Supporting.Select(WithPeak).ToList(),
    };

    private Gauge WithPeak(Gauge g) => g with { Peak = _peaks.Observe(g.Key, g.Value).Max };

    private List<SensorLine> AllSensors(Snapshot snapshot)
    {
        var hardware = snapshot.Hardware.GroupBy(h => h.Id).ToDictionary(g => g.Key, g => g.First());
        var driveLabels = DriveNamer.Label(snapshot.Hardware.Where(h => h.Kind == HardwareKind.Storage));

        return snapshot.Readings
            .Select(r =>
            {
                hardware.TryGetValue(r.HardwareId, out var hw);
                var kind = hw?.Kind ?? HardwareKind.Other;
                var name = hw is null ? r.HardwareId
                    : kind == HardwareKind.Storage ? driveLabels[hw.Id]
                    : hw.Name;
                var value = r.Value is { } v && !double.IsNaN(v) ? v : (double?)null;
                var range = _ranges.Observe($"{r.HardwareId}|{r.Kind}|{r.Name}", value);
                return new SensorLine(GroupOf(kind), name, r.Kind, r.Name, value, range.Min, range.Max);
            })
            .OrderBy(l => Array.IndexOf(GroupOrder, l.Group))
            .ThenBy(l => l.Hardware, StringComparer.Ordinal)
            .ThenBy(l => l.Kind)
            .ThenBy(l => l.Name, StringComparer.Ordinal)
            .ToList();
    }

    private static string GroupOf(HardwareKind kind) => kind switch
    {
        HardwareKind.Cpu => "Processor",
        HardwareKind.GpuNvidia or HardwareKind.GpuOther => "Graphics",
        HardwareKind.Motherboard => "Motherboard",
        HardwareKind.Storage => "Drives",
        HardwareKind.Memory => "Memory",
        _ => "Other",
    };
}
