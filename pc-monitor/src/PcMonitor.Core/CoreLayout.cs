namespace PcMonitor.Core;

/// <summary>Works out which cores form which half of the chip, and what each half is called.</summary>
public static class CoreLayouts
{
    public const string CacheTitle = "Cache half (games)";
    public const string SpeedTitle = "Speed half";

    /// <summary>
    /// A chip whose cores share two different sizes of cache has a cache half (the bigger) and a
    /// speed half. Anything else is shown as two plain halves: the page never invents a cache half
    /// it cannot see. HasCacheHalf is null when the cache sizes could not be read at all.
    /// </summary>
    /// <summary>
    /// True when Windows reported every core together with the size of its cache. Without that the
    /// page cannot tell whether this chip has a cache half, and must say so instead of guessing.
    /// </summary>
    public static bool CacheKnown(CpuTopology? topology) =>
        topology is { Cores.Count: > 0 } && topology.Cores.All(c => c.L3Bytes > 0);

    public static CoreLayout From(CpuTopology? topology, int coreCountFromSensors)
    {
        var cores = topology is { Cores.Count: > 0 }
            ? topology.Cores.OrderBy(c => c.Number).ToList()
            : Enumerable.Range(1, Math.Max(0, coreCountFromSensors)).Select(n => new CoreInfo(n, [], 0, [])).ToList();
        if (cores.Count == 0) return new CoreLayout([], null);

        var known = CacheKnown(topology);
        var byCache = cores.GroupBy(c => c.L3Bytes).ToList();
        if (known && byCache.Count == 2)
        {
            var bigger = byCache.Max(g => g.Key);
            var halves = byCache
                .OrderBy(g => g.Min(c => c.Number))
                .Select((g, i) => new HalfLayout(
                    g.Key == bigger ? HalfKind.Cache : HalfKind.Speed,
                    g.Key == bigger ? CacheTitle : SpeedTitle,
                    i + 1,
                    g.Select(c => c.Number).ToList()))
                .ToList();
            return new CoreLayout(halves, true);
        }

        var numbers = cores.Select(c => c.Number).ToList();
        var firstCount = (numbers.Count + 1) / 2;
        var plain = new[] { numbers.Take(firstCount).ToList(), numbers.Skip(firstCount).ToList() }
            .Where(h => h.Count > 0)
            .Select((h, i) => new HalfLayout(HalfKind.Plain, $"Cores {h[0]}–{h[^1]}", i + 1, h))
            .ToList();
        return new CoreLayout(plain, known ? false : null);
    }
}
