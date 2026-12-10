using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class HealthMonitorTests
{
    private static readonly TimeSpan Hold = TimeSpan.FromSeconds(10);

    private static DateTimeOffset At(double seconds) => Snap.T0.AddSeconds(seconds);

    private static IReadOnlyList<PartRow> Rows(Level processor, Level graphics = Level.Green, Level motherboard = Level.Green, Level drives = Level.Green) =>
    [
        new PartRow(PartId.Processor, "Processor", "", [], [], processor),
        new PartRow(PartId.Graphics, "Graphics", "", [], [], graphics),
        new PartRow(PartId.Motherboard, "Motherboard", "", [], [], motherboard),
        new PartRow(PartId.Drives, "Drives", "", [], [], drives),
    ];

    /// <summary>Feeds the same rows at every 2-second tick; returns every state produced.</summary>
    private static List<HealthState> Feed(HealthMonitor m, IReadOnlyList<PartRow> rows, int from, int to)
    {
        var states = new List<HealthState>();
        for (var s = from; s <= to; s += 2) states.Add(m.Update(rows, At(s)));
        return states;
    }

    [Fact]
    public void AllGreen_SaysAllNormal()
    {
        var state = new HealthMonitor(Hold).Update(Rows(Level.Green), At(0));

        Assert.Equal(Level.Green, state.Overall);
        Assert.Equal("All normal", state.StatusText);
        Assert.Empty(state.NewlyRed);
    }

    [Fact]
    public void AllNone_SaysNoSensorsAvailable()
    {
        var state = new HealthMonitor(Hold).Update(Rows(Level.None, Level.None, Level.None, Level.None), At(0));

        Assert.Equal(Level.None, state.Overall);
        Assert.Equal("No sensors available", state.StatusText);
    }

    [Fact]
    public void OnePartUnavailable_IsStillAllNormal()
    {
        var state = new HealthMonitor(Hold).Update(Rows(Level.Green, graphics: Level.None), At(0));

        Assert.Equal("All normal", state.StatusText);
    }

    [Fact]
    public void AmberCountsAsNeedsAttention()
    {
        var states = Feed(new HealthMonitor(Hold), Rows(Level.Amber), 0, 10);

        Assert.Equal("All normal", states[^2].StatusText);          // 8 seconds in
        Assert.Equal("Processor needs attention", states[^1].StatusText);
        Assert.Equal(Level.Amber, states[^1].Overall);
        Assert.All(states, s => Assert.Empty(s.NewlyRed));
    }

    [Fact]
    public void TwoParts_AreJoinedWithAnd()
    {
        var state = Feed(new HealthMonitor(Hold), Rows(Level.Amber, drives: Level.Red), 0, 10)[^1];

        Assert.Equal("Processor and Drives need attention", state.StatusText);
        Assert.Equal(Level.Red, state.Overall);
        Assert.Equal(new[] { PartId.Drives }, state.NewlyRed);
    }

    [Fact]
    public void ThreeParts_UseCommaThenAnd()
    {
        var state = Feed(new HealthMonitor(Hold), Rows(Level.Amber, Level.Amber, Level.Green, Level.Amber), 0, 10)[^1];

        Assert.Equal("Processor, Graphics and Drives need attention", state.StatusText);
    }

    [Fact]
    public void NewlyRed_FiresOnce_ThenRearmsAfterGreen()
    {
        var m = new HealthMonitor(Hold);

        var first = Feed(m, Rows(Level.Red), 0, 12);
        Assert.Equal(new[] { PartId.Processor }, first[5].NewlyRed);   // at 10 seconds
        Assert.Empty(first[6].NewlyRed);
        Assert.Equal(1, first.Count(s => s.NewlyRed.Count > 0));

        // Down to amber and back to red: not re-armed, so no second notification.
        Feed(m, Rows(Level.Amber), 14, 24);
        var again = Feed(m, Rows(Level.Red), 26, 40);
        Assert.Equal(Level.Red, again[^1].Overall);
        Assert.All(again, s => Assert.Empty(s.NewlyRed));

        // Back to green, then red again: notifies once more.
        var calm = Feed(m, Rows(Level.Green), 42, 56);
        Assert.Equal("All normal", calm[^1].StatusText);
        var third = Feed(m, Rows(Level.Red), 58, 72);
        Assert.Equal(1, third.Count(s => s.NewlyRed.Count > 0));
    }

    [Fact]
    public void MomentaryRed_NeverChangesStatusOrNotifies()
    {
        var m = new HealthMonitor(Hold);
        var states = Feed(m, Rows(Level.Green), 0, 2);
        states.Add(m.Update(Rows(Level.Red), At(4)));
        states.AddRange(Feed(m, Rows(Level.Green), 6, 20));

        Assert.All(states, s => Assert.Equal("All normal", s.StatusText));
        Assert.All(states, s => Assert.Empty(s.NewlyRed));
    }

    [Fact]
    public void RowsMissing_AreTreatedAsUnavailable()
    {
        var state = new HealthMonitor(Hold).Update([], At(0));

        Assert.Equal("No sensors available", state.StatusText);
    }
}
