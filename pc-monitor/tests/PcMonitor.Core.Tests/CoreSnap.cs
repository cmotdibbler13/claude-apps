using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

/// <summary>Test helpers for the Cores page rules.</summary>
internal static class CoreSnap
{
    private sealed class FixedSource(Snapshot snapshot) : ISensorSource
    {
        public Snapshot Read() => snapshot;

        public void Dispose()
        {
        }
    }

    /// <summary>One line of the processor's sensors, as the engine would list it.</summary>
    public static SensorLine Line(ReadingKind kind, string name, double? value) =>
        new("Processor", "AMD Ryzen 9 9950X3D", kind, name, value, null, null);

    /// <summary>A chip shaped like the 9950X3D: two threads per core, the first half with the bigger cache.</summary>
    public static CpuTopology Topology(long firstHalfL3 = 96L << 20, long secondHalfL3 = 32L << 20, int cores = 16) =>
        new(Enumerable.Range(1, cores)
            .Select(n =>
            {
                int[] threads = [2 * (n - 1), 2 * (n - 1) + 1];
                return new CoreInfo(n, threads, n <= cores / 2 ? firstHalfL3 : secondHalfL3, threads);
            })
            .ToList());

    /// <summary>The sample PC's sensors as the all-sensors list carries them.</summary>
    public static IReadOnlyList<SensorLine> SampleLines(bool hot = false)
    {
        using var source = new FixedSource(SampleData.Whitebox(Snap.T0, hot));
        return new MonitorEngine(source, new Limits(), TimeSpan.FromSeconds(10)).Tick(Snap.T0).AllSensors;
    }
}
