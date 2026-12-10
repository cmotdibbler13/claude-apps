using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

/// <summary>Test helpers for building variations of the sample snapshot.</summary>
internal static class Snap
{
    public static readonly DateTimeOffset T0 = new(2026, 12, 6, 9, 0, 0, TimeSpan.Zero);

    public static Snapshot Whitebox(bool hotCpu = false) => SampleData.Whitebox(T0, hotCpu);

    /// <summary>Replace the value of every reading with this name (optionally on one hardware Id).</summary>
    public static Snapshot Set(this Snapshot s, string readingName, double? value, string? hardwareId = null) =>
        s with
        {
            Readings = s.Readings
                .Select(r => r.Name == readingName && (hardwareId is null || r.HardwareId == hardwareId)
                    ? r with { Value = value }
                    : r)
                .ToList(),
        };

    /// <summary>Remove every reading with this name (optionally on one hardware Id).</summary>
    public static Snapshot Drop(this Snapshot s, string readingName, string? hardwareId = null) =>
        s with
        {
            Readings = s.Readings
                .Where(r => !(r.Name == readingName && (hardwareId is null || r.HardwareId == hardwareId)))
                .ToList(),
        };

    /// <summary>Remove all hardware of a kind, and its readings.</summary>
    public static Snapshot DropHardware(this Snapshot s, HardwareKind kind)
    {
        var ids = s.Hardware.Where(h => h.Kind == kind).Select(h => h.Id).ToHashSet();
        return s with
        {
            Hardware = s.Hardware.Where(h => !ids.Contains(h.Id)).ToList(),
            Readings = s.Readings.Where(r => !ids.Contains(r.HardwareId)).ToList(),
        };
    }

    public static string DriveId(this Snapshot s, string letters) =>
        s.Hardware.Single(h => h.Kind == HardwareKind.Storage && h.DriveLetters == letters).Id;

    public static PartRow Row(this IReadOnlyList<PartRow> rows, PartId part) => rows.Single(r => r.Part == part);

    public static Gauge Gauge(this PartRow row, string key) =>
        row.Main.Concat(row.Supporting).Single(g => g.Key == key);
}
