using System.Globalization;
using System.Text.RegularExpressions;

namespace PcMonitor.Core;

/// <summary>Picks each core's speed and load, and the two chiplet temperatures, out of the processor's sensors.</summary>
public static partial class CoreReadings
{
    public const string ProcessorGroup = "Processor";

    // "Core #3" is a core's speed. "Core #3 (Effective)" is a different measure that reads close
    // to zero at idle, so it must not match.
    [GeneratedRegex(@"^Core #(\d+)$")]
    private static partial Regex CoreClock();

    // One load sensor per thread, numbered from 1 in Windows' order.
    [GeneratedRegex(@"^CPU Core #(\d+)$")]
    private static partial Regex ThreadLoad();

    public static CpuReadings From(IReadOnlyList<SensorLine> sensors, CpuTopology? topology)
    {
        var speeds = new Dictionary<int, double?>();
        var loads = new Dictionary<int, double?>();
        double? ccd1 = null, ccd2 = null;

        foreach (var line in sensors)
        {
            if (line.Group != ProcessorGroup) continue;
            switch (line.Kind)
            {
                case ReadingKind.Clock when Number(CoreClock(), line.Name) is { } core:
                    speeds[core] = line.Value;
                    break;
                case ReadingKind.Load when Number(ThreadLoad(), line.Name) is { } thread:
                    loads[thread] = line.Value;
                    break;
                case ReadingKind.Temperature when line.Name == "CCD1 (Tdie)":
                    ccd1 = Temperature(line.Value);
                    break;
                case ReadingKind.Temperature when line.Name == "CCD2 (Tdie)":
                    ccd2 = Temperature(line.Value);
                    break;
            }
        }

        var known = topology is { Cores.Count: > 0 } ? topology.Cores.ToDictionary(c => c.Number) : null;
        var count = known?.Keys.Max()
            ?? (speeds.Count > 0 ? speeds.Keys.Max() : loads.Count > 0 ? (loads.Keys.Max() + 1) / 2 : 0);

        var cores = new List<CoreReading>(count);
        for (var n = 1; n <= count; n++)
        {
            // Sensor numbers count threads from 1; Windows counts them from 0.
            IEnumerable<int> threads = known is null
                ? [2 * n - 1, 2 * n]
                : known.TryGetValue(n, out var info) ? info.Threads.Select(t => t + 1) : [];
            var values = threads
                .Select(t => loads.GetValueOrDefault(t))
                .Where(v => v is not null)
                .Select(v => v!.Value)
                .ToList();
            cores.Add(new CoreReading(n, speeds.GetValueOrDefault(n), values.Count > 0 ? values.Average() : null));
        }

        return new CpuReadings(cores, ccd1, ccd2);
    }

    private static int? Number(Regex pattern, string name)
    {
        var match = pattern.Match(name);
        return match.Success && int.TryParse(match.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n > 0
            ? n
            : null;
    }

    /// <summary>Zero or below means the sensor could not be read, not that the chip is cold.</summary>
    private static double? Temperature(double? value) => value is > 0 ? value : null;
}
