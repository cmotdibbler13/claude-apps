using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class DriversVerdictTests
{
    private static DriverRow Row(Level level, string? sentence = null) => new("Row", level, null, ["line"], null, [], sentence);

    private static readonly DriverRow Green = Row(Level.Green);

    [Fact]
    public void Decide_AllGreen_NoTrouble() =>
        Assert.Equal(new Verdict(Level.Green, "No driver trouble", null), DriversVerdict.Decide([Green, Green], [Green], true));

    [Fact]
    public void Decide_OneAmberRow_UsesItsSentence() =>
        Assert.Equal(
            new Verdict(Level.Amber, "Worth a look", "The graphics driver logged errors 2 days ago"),
            DriversVerdict.Decide([Row(Level.Amber, "The graphics driver logged errors 2 days ago"), Green], [Green], true));

    [Fact]
    public void Decide_ThreeAmberRows_CountsThem() =>
        Assert.Equal(
            new Verdict(Level.Amber, "Worth a look", "3 things worth a look"),
            DriversVerdict.Decide([Row(Level.Amber, "a"), Row(Level.Amber, "b"), Green], [Green, Row(Level.Amber, "c")], true));

    [Fact]
    public void Decide_RedBeatsAmber_ShowsTheRedSentence() =>
        Assert.Equal(
            new Verdict(Level.Red, "Needs attention", "Windows crashed yesterday"),
            DriversVerdict.Decide([Row(Level.Amber, "a"), Row(Level.None)], [Row(Level.Red, "Windows crashed yesterday"), Row(Level.Red, "later")], true));

    [Fact]
    public void Decide_AnyGreyRow_IsGreyNotGreen() =>
        Assert.Equal(new Verdict(Level.None, "Could not check everything", null), DriversVerdict.Decide([Green, Row(Level.None)], [Green], true));

    [Fact]
    public void Decide_AmberBeatsGrey() =>
        Assert.Equal(Level.Amber, DriversVerdict.Decide([Row(Level.None)], [Row(Level.Amber, "a")], true).Level);

    [Fact]
    public void Decide_BeforeFirstCheck_IsChecking() =>
        Assert.Equal(new Verdict(Level.None, "Checking…", null), DriversVerdict.Decide([Row(Level.None)], [Row(Level.None)], false));
}
