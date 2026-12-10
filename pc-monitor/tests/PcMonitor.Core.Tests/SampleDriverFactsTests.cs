using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class SampleDriverFactsTests
{
    private static readonly DateTimeOffset Now = DriverSnap.Now;

    private static DriversFrame Frame(bool problem) =>
        DriversEngine.Build(DriverFactsGatherer.Read(new SampleDriverFacts(problem, Now), new SampleSystemFacts(problem: problem), Now), Now);

    [Fact]
    public void Calm_IsAllGreen()
    {
        var frame = Frame(problem: false);

        Assert.Equal(new Verdict(Level.Green, "No driver trouble", null), frame.Verdict);
        Assert.All(frame.Parts.Concat(frame.Windows), r => Assert.Equal(Level.Green, r.Level));
        Assert.Equal("RTX 4060 Ti · driver dated 21 Nov 2026", frame.Parts.Row("Graphics").Device);
        Assert.Equal(2, frame.Notes.Count);
        Assert.Equal(6, frame.MainDrivers.Count);
    }

    [Fact]
    public void Problem_ShowsEveryState()
    {
        var frame = Frame(problem: true);

        var graphics = frame.Parts.Row("Graphics");
        Assert.Equal(Level.Amber, graphics.Level);
        Assert.Equal(["Driver errors: 4, latest 4 Dec 12:40"], graphics.Lines);
        Assert.Single(graphics.Quiet);
        Assert.NotNull(graphics.Advice);

        var other = frame.Parts.Row("Other");
        Assert.Equal(Level.Amber, other.Level);
        Assert.Equal(["Windows reports a problem with Unknown device: no driver is installed"], other.Lines);

        Assert.Equal(Level.Red, frame.Windows.Row("Blue-screen crashes").Level);
        Assert.Equal(new Verdict(Level.Red, "Needs attention", "Windows crashed yesterday"), frame.Verdict);
    }

    [Fact]
    public void WithoutAGivenTime_UsesTheClock()
    {
        var dumps = new SampleDriverFacts().ReadCrashDumps();

        Assert.InRange(DateTimeOffset.Now - Assert.Single(dumps), TimeSpan.FromDays(134), TimeSpan.FromDays(136));
    }
}
