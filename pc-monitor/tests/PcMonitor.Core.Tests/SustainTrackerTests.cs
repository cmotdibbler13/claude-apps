using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class SustainTrackerTests
{
    private static readonly TimeSpan Hold = TimeSpan.FromSeconds(10);

    private static DateTimeOffset At(double seconds) => Snap.T0.AddSeconds(seconds);

    /// <summary>Feeds the same level at every 2-second tick from <paramref name="from"/> to <paramref name="to"/> inclusive.</summary>
    private static Level Feed(SustainTracker t, Level level, int from, int to)
    {
        var last = t.Sustained;
        for (var s = from; s <= to; s += 2) last = t.Update(level, At(s));
        return last;
    }

    [Fact]
    public void FirstUpdate_SeedsSustained()
    {
        var t = new SustainTracker(Hold);

        Assert.Equal(Level.Green, t.Update(Level.Green, At(0)));
        Assert.Equal(Level.Green, t.Sustained);
    }

    [Fact]
    public void FirstUpdate_None_SeedsNone()
    {
        Assert.Equal(Level.None, new SustainTracker(Hold).Update(Level.None, At(0)));
    }

    [Fact]
    public void FirstUpdate_Red_MustStillBeHeldBeforeItCounts()
    {
        var t = new SustainTracker(Hold);

        Assert.Equal(Level.Green, t.Update(Level.Red, At(0)));
        Assert.Equal(Level.Green, Feed(t, Level.Red, 2, 8));
        Assert.Equal(Level.Red, t.Update(Level.Red, At(10)));
    }

    [Fact]
    public void Spike_DoesNotChangeSustained()
    {
        var t = new SustainTracker(Hold);
        t.Update(Level.Green, At(0));
        Assert.Equal(Level.Green, t.Update(Level.Red, At(2)));

        for (var s = 4; s <= 14; s += 2)
            Assert.Equal(Level.Green, t.Update(Level.Green, At(s)));
    }

    [Fact]
    public void RedHeldForTenSeconds_BecomesRed()
    {
        var t = new SustainTracker(Hold);
        t.Update(Level.Green, At(0));

        Assert.Equal(Level.Green, Feed(t, Level.Red, 2, 10));
        Assert.Equal(Level.Red, t.Update(Level.Red, At(12)));
    }

    [Fact]
    public void FlickerBetweenAmberAndRed_SettlesOnAmber()
    {
        var t = new SustainTracker(Hold);
        t.Update(Level.Green, At(0));
        var last = Level.Green;
        for (var s = 2; s <= 12; s += 2)
            last = t.Update(s % 4 == 2 ? Level.Amber : Level.Red, At(s));

        Assert.Equal(Level.Amber, last);
    }

    [Fact]
    public void Recovery_StepsDownOnlyAfterHold()
    {
        var t = new SustainTracker(Hold);
        Feed(t, Level.Red, 0, 10);
        Assert.Equal(Level.Red, t.Sustained);

        Assert.Equal(Level.Red, Feed(t, Level.Green, 12, 20));
        Assert.Equal(Level.Green, t.Update(Level.Green, At(22)));
    }

    [Fact]
    public void IrregularTicks_UseTheAnchorSample()
    {
        var t = new SustainTracker(Hold);
        t.Update(Level.Green, At(0));
        t.Update(Level.Red, At(1));

        Assert.Equal(Level.Red, t.Update(Level.Red, At(11)));
    }

    [Fact]
    public void ClockGoingBackwards_DoesNotFreezeTheTracker()
    {
        var t = new SustainTracker(Hold);
        Feed(t, Level.Green, 3600, 3610);

        // The system clock is set back an hour, then the part runs red for ten seconds.
        Assert.Equal(Level.Green, Feed(t, Level.Red, 0, 8));
        Assert.Equal(Level.Red, t.Update(Level.Red, At(10)));
    }

    [Fact]
    public void ZeroHold_FollowsTheCurrentLevelImmediately()
    {
        var t = new SustainTracker(TimeSpan.Zero);
        t.Update(Level.Green, At(0));

        Assert.Equal(Level.Red, t.Update(Level.Red, At(2)));
        Assert.Equal(Level.Green, t.Update(Level.Green, At(4)));
    }
}
