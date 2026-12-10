using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class NowLineTests
{
    /// <summary>
    /// Sixteen cores: 1-8 the cache half, 9-16 the speed half. Resting cores are taken from the
    /// start of the speed half and the end of the cache half; the first `busy` cores still awake
    /// are at 80% and the rest at 2%.
    /// </summary>
    private static List<CoreState> Cores(int busy, int restingSpeed = 0, int restingCache = 0, bool plain = false)
    {
        var states = new List<CoreState>();
        for (var n = 1; n <= 16; n++)
        {
            var resting = n > 8 ? n <= 8 + restingSpeed : n > 8 - restingCache;
            var isBusy = !resting && busy > 0;
            if (isBusy) busy--;
            var half = plain ? HalfKind.Plain : n <= 8 ? HalfKind.Cache : HalfKind.Speed;
            states.Add(new CoreState(n, half, isBusy ? 80 : 2, resting));
        }
        return states;
    }

    [Fact]
    public void Describe_NoLoads_NotAvailable()
    {
        var cores = Cores(0, restingSpeed: 2).Select(c => c with { LoadPercent = null }).ToList();

        Assert.Equal("Core readings are not available", NowLine.Describe(cores, parkingKnown: true));
    }

    [Fact]
    public void Describe_NoCores_NotAvailable() =>
        Assert.Equal("Core readings are not available", NowLine.Describe([], parkingKnown: true));

    [Fact]
    public void Describe_FourteenBusy_AllCoresWorking() =>
        Assert.Equal("All cores working — heavy work such as rendering", NowLine.Describe(Cores(14), true));

    [Fact]
    public void Describe_SixteenBusy_AllCoresWorking() =>
        Assert.Equal("All cores working — heavy work such as rendering", NowLine.Describe(Cores(16), true));

    [Fact]
    public void Describe_AllWorkingButSomeResting_SaysHowMany() =>
        Assert.Equal("All cores working — heavy work such as rendering, 2 resting", NowLine.Describe(Cores(14, restingSpeed: 2), true));

    [Fact]
    public void Describe_ThirteenBusy_CountsThem() =>
        Assert.Equal("13 cores busy, nothing resting", NowLine.Describe(Cores(13), true));

    [Fact]
    public void Describe_OneBusy_Singular() =>
        Assert.Equal("1 core busy, nothing resting", NowLine.Describe(Cores(1), true));

    [Theory]
    [InlineData(50.0, "1 core busy, nothing resting")]
    [InlineData(49.9, "Light use, nothing resting")]
    public void Describe_LoadExactlyFifty_IsBusy(double load, string expected)
    {
        var cores = Cores(0);
        cores[3] = cores[3] with { LoadPercent = load };

        Assert.Equal(expected, NowLine.Describe(cores, true));
    }

    [Fact]
    public void Describe_SpeedHalfResting_CacheBusy() =>
        Assert.Equal("Cache half working, speed half resting — a game or similar", NowLine.Describe(Cores(3, restingSpeed: 8), true));

    [Fact]
    public void Describe_SpeedHalfResting_NothingBusy() =>
        Assert.Equal("Light use, 8 resting", NowLine.Describe(Cores(0, restingSpeed: 8), true));

    [Fact]
    public void Describe_SomeResting_AppendsCount() =>
        Assert.Equal("2 cores busy, 3 resting", NowLine.Describe(Cores(2, restingSpeed: 2, restingCache: 1), true));

    [Fact]
    public void Describe_ParkingUnknown_NoSuffix()
    {
        Assert.Equal("Light use", NowLine.Describe(Cores(0), parkingKnown: false));
        Assert.Equal("2 cores busy", NowLine.Describe(Cores(2), parkingKnown: false));
    }

    [Fact]
    public void Describe_PlainHalves_NeverSaysCacheHalf() =>
        Assert.Equal("2 cores busy, 8 resting", NowLine.Describe(Cores(2, restingSpeed: 8, plain: true), true));

    [Fact]
    public void Describe_SomeLoadsMissing_CountsTheOnesItHas()
    {
        var cores = Cores(2);
        cores[10] = cores[10] with { LoadPercent = null };

        Assert.Equal("2 cores busy, nothing resting", NowLine.Describe(cores, true));
    }
}
