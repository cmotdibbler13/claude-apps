using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class CoreReadingsTests
{
    private static SensorLine Clock(int core, double? mhz) => CoreSnap.Line(ReadingKind.Clock, $"Core #{core}", mhz);

    private static SensorLine Load(int thread, double? percent) => CoreSnap.Line(ReadingKind.Load, $"CPU Core #{thread}", percent);

    [Fact]
    public void From_PairsThreadsIntoCores()
    {
        var r = CoreReadings.From([Clock(1, 4900), Clock(2, 3200), Load(1, 10), Load(2, 30), Load(3, 100), Load(4, 0)], null);

        Assert.Equal(new CoreReading(1, 4900, 20), r.Cores[0]);
        Assert.Equal(new CoreReading(2, 3200, 50), r.Cores[1]);
        Assert.Equal(2, r.Cores.Count);
    }

    [Fact]
    public void From_IgnoresEffectiveClocks()
    {
        var r = CoreReadings.From([CoreSnap.Line(ReadingKind.Clock, "Core #1 (Effective)", 195), Clock(1, 3600)], null);

        Assert.Equal(3600, r.Cores.Single().SpeedMhz);
    }

    [Fact]
    public void From_OneThreadMissing_UsesTheOther()
    {
        var r = CoreReadings.From([Clock(1, 3000), Load(1, 40), Load(2, null)], null);

        Assert.Equal(40, r.Cores[0].LoadPercent);
    }

    [Fact]
    public void From_NoLoadSensors_LoadIsNull_SpeedKept()
    {
        var r = CoreReadings.From([Clock(1, 3000), Clock(2, 3100)], null);

        Assert.Equal([new CoreReading(1, 3000, null), new CoreReading(2, 3100, null)], r.Cores);
    }

    [Fact]
    public void From_NoClocks_SpeedIsNull_LoadKept()
    {
        var r = CoreReadings.From([Load(1, 10), Load(2, 20), Load(3, 30), Load(4, 50)], null);

        Assert.Equal([new CoreReading(1, null, 15), new CoreReading(2, null, 40)], r.Cores);
    }

    [Fact]
    public void From_IgnoresOtherGroups()
    {
        var graphics = new SensorLine("Graphics", "NVIDIA GeForce RTX 4060 Ti", ReadingKind.Clock, "Core #1", 2500, null, null);

        var r = CoreReadings.From([graphics], null);

        Assert.Empty(r.Cores);
    }

    [Fact]
    public void From_UsesTopologyThreads()
    {
        // A chip with one thread per core: load sensor 1 is core 1, load sensor 2 is core 2.
        var topology = new CpuTopology([new CoreInfo(1, [0], 32L << 20, [0]), new CoreInfo(2, [1], 32L << 20, [1])]);

        var r = CoreReadings.From([Load(1, 10), Load(2, 90)], topology);

        Assert.Equal([new CoreReading(1, null, 10), new CoreReading(2, null, 90)], r.Cores);
    }

    [Fact]
    public void From_TopologySetsTheCoreCount_EvenWithNoSensors()
    {
        var r = CoreReadings.From([], CoreSnap.Topology());

        Assert.Equal(16, r.Cores.Count);
        Assert.All(r.Cores, c => Assert.Equal((null, null), (c.SpeedMhz, c.LoadPercent)));
    }

    [Theory]
    [InlineData(0.0)]
    [InlineData(-5.0)]
    public void From_ChipletTemperatureZeroOrBelow_IsNull(double value)
    {
        var r = CoreReadings.From(
            [CoreSnap.Line(ReadingKind.Temperature, "CCD1 (Tdie)", value), CoreSnap.Line(ReadingKind.Temperature, "CCD2 (Tdie)", 41)], null);

        Assert.Null(r.Ccd1);
        Assert.Equal(41, r.Ccd2);
    }

    [Fact]
    public void From_Sample_SixteenCoresAllWithSpeedAndLoad()
    {
        var r = CoreReadings.From(CoreSnap.SampleLines(), CoreSnap.Topology());

        Assert.Equal(Enumerable.Range(1, 16), r.Cores.Select(c => c.Number));
        Assert.All(r.Cores, c => { Assert.NotNull(c.SpeedMhz); Assert.NotNull(c.LoadPercent); });
        Assert.Equal(new CoreReading(1, 4900, 12), r.Cores[0]);
        Assert.Equal((57.5, 51.4), (r.Ccd1, r.Ccd2));
    }

    [Fact]
    public void From_HotSample_EveryCoreAtFullLoad()
    {
        var r = CoreReadings.From(CoreSnap.SampleLines(hot: true), CoreSnap.Topology());

        Assert.All(r.Cores, c => Assert.True(c.LoadPercent >= 90));
        Assert.Equal((5100, 5600), (r.Cores[0].SpeedMhz, r.Cores[15].SpeedMhz));
    }
}
