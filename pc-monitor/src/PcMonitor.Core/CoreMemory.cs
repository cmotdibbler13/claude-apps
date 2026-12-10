namespace PcMonitor.Core;

/// <summary>
/// What each core has reached since the app was opened: its highest load and highest speed.
/// Kept only in memory, and never lowered by a missing reading.
/// </summary>
public sealed class CoreMemory
{
    /// <summary>A core "has run at full load" once one reading reaches this.</summary>
    public const double FullLoadPercent = 90;

    private readonly Dictionary<int, double> _load = [];
    private readonly Dictionary<int, double> _speed = [];

    public void Observe(IReadOnlyList<CoreReading> cores)
    {
        foreach (var core in cores)
        {
            Raise(_load, core.Number, core.LoadPercent);
            Raise(_speed, core.Number, core.SpeedMhz);
        }
    }

    public double? PeakLoad(int core) => _load.TryGetValue(core, out var v) ? v : null;

    public double? PeakSpeedMhz(int core) => _speed.TryGetValue(core, out var v) ? v : null;

    public bool HasRunAtFullLoad(int core) => PeakLoad(core) >= FullLoadPercent;

    /// <summary>The highest speed any of these cores has reached; null if none has a speed yet.</summary>
    public double? TopSpeedMhz(IEnumerable<int> cores)
    {
        double? top = null;
        foreach (var core in cores)
        {
            if (PeakSpeedMhz(core) is { } speed && !(speed <= top)) top = speed;
        }
        return top;
    }

    private static void Raise(Dictionary<int, double> peaks, int core, double? value)
    {
        if (value is not { } v || double.IsNaN(v)) return;
        if (!peaks.TryGetValue(core, out var current) || v > current) peaks[core] = v;
    }
}
