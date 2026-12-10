using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class RangeTrackerTests
{
    [Fact]
    public void Observe_TracksMinAndMaxPerKey()
    {
        var t = new RangeTracker();

        Assert.Equal(new ValueRange(5, 5), t.Observe("a", 5));
        Assert.Equal(new ValueRange(5, 9), t.Observe("a", 9));
        Assert.Equal(new ValueRange(3, 9), t.Observe("a", 3));
        Assert.Equal(new ValueRange(100, 100), t.Observe("b", 100));
    }

    [Fact]
    public void Observe_NullOrNaN_LeavesRangeAlone()
    {
        var t = new RangeTracker();

        Assert.Equal(new ValueRange(null, null), t.Observe("a", null));
        t.Observe("a", 5);
        Assert.Equal(new ValueRange(5, 5), t.Observe("a", null));
        Assert.Equal(new ValueRange(5, 5), t.Observe("a", double.NaN));
    }
}
