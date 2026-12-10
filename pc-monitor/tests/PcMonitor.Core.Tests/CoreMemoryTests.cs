using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class CoreMemoryTests
{
    private static void See(CoreMemory memory, int core, double? mhz, double? load) =>
        memory.Observe([new CoreReading(core, mhz, load)]);

    [Fact]
    public void Observe_KeepsTheHighestLoadAndSpeed()
    {
        var memory = new CoreMemory();
        See(memory, 1, 3000, 40);
        See(memory, 1, 5600, 95);
        See(memory, 1, 3100, 10);

        Assert.Equal(95, memory.PeakLoad(1));
        Assert.Equal(5600, memory.PeakSpeedMhz(1));
    }

    [Fact]
    public void HasRunAtFullLoad_NeedsNinetyOnOneReading()
    {
        var memory = new CoreMemory();
        See(memory, 1, null, 89.9);
        Assert.False(memory.HasRunAtFullLoad(1));

        See(memory, 1, null, 90);
        Assert.True(memory.HasRunAtFullLoad(1));

        See(memory, 1, null, 5);
        Assert.True(memory.HasRunAtFullLoad(1));
    }

    [Fact]
    public void Observe_NullsDoNotEraseAPeak()
    {
        var memory = new CoreMemory();
        See(memory, 1, 5000, 95);
        See(memory, 1, null, null);

        Assert.Equal(95, memory.PeakLoad(1));
        Assert.Equal(5000, memory.PeakSpeedMhz(1));
    }

    [Fact]
    public void TopSpeedMhz_IsPerGroupOfCores()
    {
        var memory = new CoreMemory();
        memory.Observe([new CoreReading(1, 5100, 10), new CoreReading(9, 5600, 10)]);

        Assert.Equal(5100, memory.TopSpeedMhz(Enumerable.Range(1, 8)));
        Assert.Equal(5600, memory.TopSpeedMhz(Enumerable.Range(9, 8)));
        Assert.Null(memory.TopSpeedMhz([3]));
    }

    [Fact]
    public void UnknownCore_HasNoPeaks()
    {
        var memory = new CoreMemory();

        Assert.Null(memory.PeakLoad(99));
        Assert.Null(memory.PeakSpeedMhz(99));
        Assert.False(memory.HasRunAtFullLoad(99));
    }

    [Fact]
    public void Observe_NotANumber_IsIgnored()
    {
        var memory = new CoreMemory();
        See(memory, 1, double.NaN, double.NaN);

        Assert.Null(memory.PeakLoad(1));
        Assert.Null(memory.PeakSpeedMhz(1));
    }
}
