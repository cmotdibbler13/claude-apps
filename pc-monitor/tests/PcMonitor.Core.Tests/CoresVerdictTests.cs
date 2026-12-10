using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class CoresVerdictTests
{
    private const TickState Pass = TickState.Pass, Fail = TickState.Fail, NotNeeded = TickState.NotNeeded, Unavailable = TickState.Unavailable;

    private static List<SetupTick> Ticks(params TickState[] states) =>
        states.Select((s, i) => new SetupTick($"tick{i}", s, $"text {i}", s == Fail ? $"advice {i}" : null)).ToList();

    private static ErrorSummary Errors(int corrected = 0, int serious = 0, bool available = true) =>
        new(available, corrected, serious, "", Level.None);

    [Fact]
    public void Decide_AllReadAndClean_Green() =>
        Assert.Equal(new Verdict(Level.Green, "Working as designed", null),
            CoresVerdict.Decide(Ticks(Pass, Pass, Pass, Pass), Errors(), firstCheckDone: true));

    [Fact]
    public void Decide_NotNeededTicks_StillGreen() =>
        Assert.Equal(Level.Green, CoresVerdict.Decide(Ticks(NotNeeded, NotNeeded, Pass, Pass), Errors(), true).Level);

    [Fact]
    public void Decide_FailedTick_AmberWithItsAdvice() =>
        Assert.Equal(new Verdict(Level.Amber, "Check set-up", "advice 1"),
            CoresVerdict.Decide(Ticks(Pass, Fail, Pass, Fail), Errors(), true));

    [Theory]
    [InlineData(2, "2 corrected errors logged")]
    [InlineData(1, "1 corrected error logged")]
    public void Decide_CorrectedErrors_Amber(int count, string text) =>
        Assert.Equal(new Verdict(Level.Amber, text, null),
            CoresVerdict.Decide(Ticks(Pass, Pass, Pass, Pass), Errors(corrected: count), true));

    [Theory]
    [InlineData(1, "1 serious error logged")]
    [InlineData(3, "3 serious errors logged")]
    public void Decide_SeriousErrors_RedBeatsEverything(int count, string text) =>
        Assert.Equal(new Verdict(Level.Red, text, null),
            CoresVerdict.Decide(Ticks(Pass, Fail, Unavailable, Pass), Errors(corrected: 4, serious: count), true));

    [Fact]
    public void Decide_FailedTickBeatsCorrectedErrors() =>
        Assert.Equal("Check set-up", CoresVerdict.Decide(Ticks(Fail, Pass, Pass, Pass), Errors(corrected: 2), true).Text);

    [Fact]
    public void Decide_BeforeFirstCheck_Checking() =>
        Assert.Equal(new Verdict(Level.None, "Checking…", null),
            CoresVerdict.Decide(Ticks(Unavailable, Unavailable, Unavailable, Unavailable), Errors(available: false), firstCheckDone: false));

    [Fact]
    public void Decide_UnreadableItem_IsGreyNotGreen()
    {
        var grey = new Verdict(Level.None, "Could not check everything", null);

        Assert.Equal(grey, CoresVerdict.Decide(Ticks(Pass, Unavailable, Pass, Pass), Errors(), true));
        Assert.Equal(grey, CoresVerdict.Decide(Ticks(Pass, Pass, Pass, Pass), Errors(available: false), true));
    }

    [Fact]
    public void Decide_FailBeatsUnavailable() =>
        Assert.Equal(new Verdict(Level.Amber, "Check set-up", "advice 0"),
            CoresVerdict.Decide(Ticks(Fail, Unavailable, Pass, Pass), Errors(available: false), true));
}
