using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class ReadWatchTests
{
    private static readonly DateTimeOffset T = new(2026, 12, 6, 12, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan Limit = TimeSpan.FromMinutes(5);

    [Fact]
    public void IsStuck_NothingStarted_IsFalse() =>
        Assert.False(new ReadWatch().IsStuck(T, Limit));

    [Fact]
    public void IsStuck_ReadRunningWithinLimit_IsFalse()
    {
        var watch = new ReadWatch();
        watch.Begin(T);
        Assert.False(watch.IsStuck(T.AddMinutes(5), Limit));
    }

    [Fact]
    public void IsStuck_ReadRunningPastLimit_IsTrue()
    {
        var watch = new ReadWatch();
        watch.Begin(T);
        Assert.True(watch.IsStuck(T.AddMinutes(5).AddSeconds(1), Limit));
    }

    [Fact]
    public void IsStuck_ReadFinishedLongAgo_IsFalse()
    {
        // The PC slept for hours between reads: nothing is stuck, so the last answers still stand.
        var watch = new ReadWatch();
        watch.Begin(T);
        watch.End();
        Assert.False(watch.IsStuck(T.AddHours(8), Limit));
    }
}

public class SkipTallyTests
{
    [Fact]
    public void Check_NothingSkipped_DoesNotThrow()
    {
        var tally = new SkipTally();
        tally.Check();
        tally.Kept();
        tally.Check();
    }

    [Fact]
    public void Check_AFewSkippedAmongMany_DoesNotThrow()
    {
        var tally = new SkipTally(allowed: 5);
        for (var i = 0; i < 100; i++) tally.Kept();
        for (var i = 0; i < 5; i++) tally.Skipped(new FormatException("bad"));
        tally.Check();
    }

    [Fact]
    public void Check_EverythingSkipped_ThrowsWithTheFirstCause()
    {
        var tally = new SkipTally();
        var first = new FormatException("first");
        tally.Skipped(first);
        tally.Skipped(new FormatException("second"));

        var thrown = Assert.Throws<InvalidOperationException>(tally.Check);
        Assert.Same(first, thrown.InnerException);
    }

    [Fact]
    public void Check_TooManySkipped_Throws()
    {
        var tally = new SkipTally(allowed: 5);
        for (var i = 0; i < 100; i++) tally.Kept();
        for (var i = 0; i < 6; i++) tally.Skipped(new FormatException("bad"));
        Assert.Throws<InvalidOperationException>(tally.Check);
    }
}
