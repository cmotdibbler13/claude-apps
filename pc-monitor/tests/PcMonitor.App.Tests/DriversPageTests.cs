using PcMonitor.App;
using PcMonitor.Core;

namespace PcMonitor.App.Tests;

public class DriversPageTests
{
    private static readonly DateTimeOffset Noon = new(2026, 12, 5, 12, 0, 0, TimeSpan.Zero);

    private static DriversFrame Frame(bool problem = false) =>
        DriversEngine.Build(DriverFactsGatherer.Read(new SampleDriverFacts(problem, Noon), new SampleSystemFacts(), Noon), Noon);

    [Fact]
    public void Apply_NewCheck_FillsThePage()
    {
        var page = new DriversViewModel();
        var frame = Frame(problem: true);

        page.Apply(frame, Noon);

        Assert.Equal(frame.Verdict.Text, page.VerdictText);
        Assert.Equal(frame.Parts.Count, page.Parts.Count);
        Assert.Equal(frame.Windows.Count, page.Windows.Count);
        Assert.Equal(frame.Parts[0].Title, page.Parts[0].Title);
        Assert.Contains(page.Parts, row => row.Glyph == "●");
        Assert.Equal("checked 12:00", page.CheckedText);
    }

    [Fact]
    public void Apply_SameCheckAgain_DoesNotRedraw()
    {
        var page = new DriversViewModel();
        var frame = Frame();
        var redraws = 0;
        page.Applied += () => redraws++;

        page.Apply(frame, Noon);
        page.Apply(frame, Noon.AddSeconds(2));

        Assert.Equal(1, redraws);
    }

    [Fact]
    public void Apply_SameCheckAfterMidnight_ShowsItsDate()
    {
        var page = new DriversViewModel();
        var frame = Frame();
        page.Apply(frame, Noon);

        page.Apply(frame, Noon.AddHours(13));

        Assert.Equal("checked 5 Dec 12:00", page.CheckedText);
    }

    [Fact]
    public void Apply_WaitingFrame_SaysChecking()
    {
        var page = new DriversViewModel();

        page.Apply(DriversEngine.Waiting, Noon);

        Assert.Equal(DriversVerdict.Checking, page.VerdictText);
        Assert.Equal("", page.CheckedText);
    }

    [Fact]
    public async Task Feed_FirstCheck_ReplacesWaiting()
    {
        using var feed = new DriversFeed(new SampleDriverFacts(), new SampleSystemFacts());

        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (ReferenceEquals(feed.Current, DriversEngine.Waiting) && DateTime.UtcNow < deadline) await Task.Delay(20);

        Assert.NotSame(DriversEngine.Waiting, feed.Current);
        Assert.NotNull(feed.Current.CheckedAt);
        Assert.NotEmpty(feed.Current.Parts);
    }
}
