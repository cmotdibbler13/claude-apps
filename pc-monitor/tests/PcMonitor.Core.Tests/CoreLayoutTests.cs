using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class CoreLayoutTests
{
    [Fact]
    public void From_Whitebox_CacheHalfIsCores1To8()
    {
        var layout = CoreLayouts.From(CoreSnap.Topology(), 16);

        Assert.True(layout.HasCacheHalf);
        Assert.Equal((HalfKind.Cache, "Cache half (games)", 1), (layout.Halves[0].Kind, layout.Halves[0].Title, layout.Halves[0].CcdNumber));
        Assert.Equal(Enumerable.Range(1, 8), layout.Halves[0].CoreNumbers);
        Assert.Equal((HalfKind.Speed, "Speed half", 2), (layout.Halves[1].Kind, layout.Halves[1].Title, layout.Halves[1].CcdNumber));
        Assert.Equal(Enumerable.Range(9, 8), layout.Halves[1].CoreNumbers);
    }

    [Fact]
    public void From_BigCacheOnSecondChiplet_SecondHalfIsTheCacheHalf()
    {
        var layout = CoreLayouts.From(CoreSnap.Topology(32L << 20, 96L << 20), 16);

        Assert.True(layout.HasCacheHalf);
        Assert.Equal((HalfKind.Speed, 1), (layout.Halves[0].Kind, layout.Halves[0].CcdNumber));
        Assert.Equal(Enumerable.Range(1, 8), layout.Halves[0].CoreNumbers);
        Assert.Equal((HalfKind.Cache, "Cache half (games)", 2), (layout.Halves[1].Kind, layout.Halves[1].Title, layout.Halves[1].CcdNumber));
        Assert.Equal(Enumerable.Range(9, 8), layout.Halves[1].CoreNumbers);
    }

    [Fact]
    public void From_EqualCache_PlainHalvesAndNoCacheHalf()
    {
        var layout = CoreLayouts.From(CoreSnap.Topology(32L << 20, 32L << 20), 16);

        Assert.False(layout.HasCacheHalf);
        Assert.Equal(["Cores 1–8", "Cores 9–16"], layout.Halves.Select(h => h.Title));
        Assert.All(layout.Halves, h => Assert.Equal(HalfKind.Plain, h.Kind));
        Assert.Equal([1, 2], layout.Halves.Select(h => h.CcdNumber));
    }

    [Fact]
    public void From_NoTopology_SplitsTheSensorCoreCount()
    {
        var layout = CoreLayouts.From(null, 16);

        // Not "no cache half": Windows could not say, and the page must not pretend it could.
        Assert.Null(layout.HasCacheHalf);
        Assert.Equal(["Cores 1–8", "Cores 9–16"], layout.Halves.Select(h => h.Title));
        Assert.Equal(Enumerable.Range(9, 8), layout.Halves[1].CoreNumbers);
    }

    [Theory]
    [InlineData(0L, 0L)]            // Windows listed the cores but no cache sizes
    [InlineData(96L << 20, 0L)]     // ... or only some of them
    public void From_CacheSizesMissing_CacheHalfUnknownAndPlainHalves(long first, long second)
    {
        var layout = CoreLayouts.From(CoreSnap.Topology(first, second), 16);

        Assert.Null(layout.HasCacheHalf);
        Assert.Equal(["Cores 1–8", "Cores 9–16"], layout.Halves.Select(h => h.Title));
        Assert.All(layout.Halves, h => Assert.Equal(HalfKind.Plain, h.Kind));
    }

    [Fact]
    public void CacheKnown_OnlyWhenEveryCoreHasACacheSize()
    {
        Assert.True(CoreLayouts.CacheKnown(CoreSnap.Topology()));
        Assert.True(CoreLayouts.CacheKnown(CoreSnap.Topology(32L << 20, 32L << 20)));
        Assert.False(CoreLayouts.CacheKnown(null));
        Assert.False(CoreLayouts.CacheKnown(new CpuTopology([])));
        Assert.False(CoreLayouts.CacheKnown(CoreSnap.Topology(96L << 20, 0)));
    }

    [Fact]
    public void From_NoCoresAtAll_NoHalves()
    {
        Assert.Empty(CoreLayouts.From(null, 0).Halves);
        Assert.Empty(CoreLayouts.From(new CpuTopology([]), 0).Halves);
    }

    [Fact]
    public void From_OddCoreCount_FirstHalfTakesTheExtraCore()
    {
        var layout = CoreLayouts.From(null, 5);

        Assert.Equal(["Cores 1–3", "Cores 4–5"], layout.Halves.Select(h => h.Title));
    }
}
