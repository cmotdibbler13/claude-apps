using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class SetupChecksTests
{
    private static readonly SetupFacts Healthy = new(true, true, true, new PowerPlan("Balanced", true), new CoreCount(16, 16));

    private static SetupTick Tick(SetupFacts? facts, string key, bool hasCacheHalf = true) =>
        SetupChecks.Evaluate(facts, hasCacheHalf).Single(t => t.Key == key);

    [Fact]
    public void Evaluate_Healthy_FourPassesInOrder()
    {
        var ticks = SetupChecks.Evaluate(Healthy, hasCacheHalf: true);

        Assert.Equal(["optimiser", "gamemode", "power", "cores"], ticks.Select(t => t.Key));
        Assert.All(ticks, t => { Assert.Equal(TickState.Pass, t.State); Assert.Null(t.Advice); });
        Assert.Equal(
            ["AMD cache optimiser running", "Game Mode on", "Balanced power plan", "16 of 16 cores enabled"],
            ticks.Select(t => t.Text));
    }

    [Fact]
    public void Evaluate_OptimiserStopped_FailsWithAdvice() =>
        Assert.Equal(
            new SetupTick("optimiser", TickState.Fail, "AMD cache optimiser not running",
                "AMD's cache optimiser is not running. Reinstall the AMD chipset driver."),
            Tick(Healthy with { OptimiserRunning = false }, "optimiser"));

    [Fact]
    public void Evaluate_GameModeOff_FailsWithAdvice() =>
        Assert.Equal(
            new SetupTick("gamemode", TickState.Fail, "Game Mode off", "Turn on Game Mode in Windows Settings › Gaming."),
            Tick(Healthy with { GameModeOn = false }, "gamemode"));

    [Fact]
    public void Evaluate_GameBarMissing_FailsEvenIfGameModeUnknown() =>
        Assert.Equal(
            new SetupTick("gamemode", TickState.Fail, "Xbox Game Bar not installed",
                "Xbox Game Bar is not installed; games may use the wrong half."),
            Tick(Healthy with { GameBarInstalled = false, GameModeOn = null }, "gamemode"));

    [Fact]
    public void Evaluate_HighPerformancePlan_NamesIt() =>
        Assert.Equal(
            new SetupTick("power", TickState.Fail, "High performance power plan",
                "Windows is on the High performance power plan. AMD recommends Balanced for this chip."),
            Tick(Healthy with { PowerPlan = new PowerPlan("High performance", false) }, "power"));

    [Fact]
    public void Evaluate_FewerCoresEnabled_Fails() =>
        Assert.Equal(
            new SetupTick("cores", TickState.Fail, "8 of 16 cores enabled", "Only 8 of 16 cores are enabled. Check the BIOS."),
            Tick(Healthy with { CoreCount = new CoreCount(8, 16) }, "cores"));

    [Fact]
    public void Evaluate_NullFacts_AllUnavailable()
    {
        var ticks = SetupChecks.Evaluate(null, hasCacheHalf: true);

        Assert.All(ticks, t => { Assert.Equal(TickState.Unavailable, t.State); Assert.Null(t.Advice); });
        Assert.Equal(
            ["AMD cache optimiser: not available", "Game Mode: not available", "Power plan: not available", "Cores enabled: not available"],
            ticks.Select(t => t.Text));
    }

    [Fact]
    public void Evaluate_GameModeUnreadable_IsUnavailableNotFail()
    {
        Assert.Equal(TickState.Unavailable, Tick(Healthy with { GameModeOn = null }, "gamemode").State);
        Assert.Equal(TickState.Unavailable, Tick(Healthy with { GameBarInstalled = null }, "gamemode").State);
    }

    [Fact]
    public void Evaluate_GameModeOff_FailsEvenIfGameBarUnknown() =>
        Assert.Equal("Game Mode off", Tick(Healthy with { GameBarInstalled = null, GameModeOn = false }, "gamemode").Text);

    [Fact]
    public void Evaluate_NoCacheHalf_OptimiserAndGameModeNotNeeded()
    {
        var facts = Healthy with { OptimiserRunning = false, GameModeOn = false };

        var ticks = SetupChecks.Evaluate(facts, hasCacheHalf: false);

        Assert.Equal(new SetupTick("optimiser", TickState.NotNeeded, "AMD cache optimiser not needed", null), ticks[0]);
        Assert.Equal(new SetupTick("gamemode", TickState.NotNeeded, "Game Mode not needed", null), ticks[1]);
        Assert.Equal(TickState.Pass, ticks[2].State);
        Assert.Equal(TickState.Pass, ticks[3].State);
    }

    [Fact]
    public void Evaluate_CacheHalfUnknown_OptimiserAndGameModeAreNotAvailable()
    {
        // Whether this chip needs them could not be read, so neither "pass" nor "not needed" is honest.
        var ticks = SetupChecks.Evaluate(Healthy, hasCacheHalf: null);

        Assert.Equal(new SetupTick("optimiser", TickState.Unavailable, "AMD cache optimiser: not available", null), ticks[0]);
        Assert.Equal(new SetupTick("gamemode", TickState.Unavailable, "Game Mode: not available", null), ticks[1]);
        Assert.Equal(TickState.Pass, ticks[2].State);
        Assert.Equal(TickState.Pass, ticks[3].State);
    }

    [Fact]
    public void Evaluate_NoCacheHalf_NothingReadable_StillNotNeeded()
    {
        var ticks = SetupChecks.Evaluate(null, hasCacheHalf: false);

        Assert.Equal(
            [TickState.NotNeeded, TickState.NotNeeded, TickState.Unavailable, TickState.Unavailable],
            ticks.Select(t => t.State));
    }
}
