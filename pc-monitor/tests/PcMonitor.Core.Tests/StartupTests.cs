using System.Xml.Linq;
using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class StartupTests
{
    [Fact]
    public void Decide_Elevated_RunsNormal() =>
        Assert.Equal(new StartupPlan(StartupAction.RunNormal), StartupDecision.Decide([], isElevated: true));

    [Fact]
    public void Decide_NotElevated_Relaunches() =>
        Assert.Equal(new StartupPlan(StartupAction.RelaunchElevated), StartupDecision.Decide([], isElevated: false));

    [Fact]
    public void Decide_NotElevatedWithNoElevate_RunsLimited() =>
        Assert.Equal(new StartupPlan(StartupAction.RunLimited), StartupDecision.Decide(["--no-elevate"], isElevated: false));

    [Fact]
    public void Decide_ElevatedWithNoElevate_RunsNormal() =>
        Assert.Equal(StartupAction.RunNormal, StartupDecision.Decide(["--no-elevate"], isElevated: true).Action);

    [Fact]
    public void Decide_DemoProblem_RunsDemoWithProblem()
    {
        Assert.Equal(new StartupPlan(StartupAction.RunDemo, DemoProblem: true), StartupDecision.Decide(["--demo-problem"], isElevated: false));
        Assert.Equal(new StartupPlan(StartupAction.RunDemo, DemoProblem: true), StartupDecision.Decide(["--DEMO-PROBLEM"], isElevated: true));
        Assert.Equal(new StartupPlan(StartupAction.RunDemo, StartInTray: true, DemoProblem: true), StartupDecision.Decide(["--demo-problem", "--tray"], isElevated: false));
    }

    [Fact]
    public void InstanceKey_Demo_IsSeparateFromTheRealApp()
    {
        // A demo copy shows made-up readings, so it must be able to open next to the real, running app.
        Assert.Equal("PcMonitor", StartupDecision.InstanceKey(StartupAction.RunNormal));
        Assert.Equal("PcMonitor", StartupDecision.InstanceKey(StartupAction.RunLimited));
        Assert.Equal("PcMonitor", StartupDecision.InstanceKey(StartupAction.RelaunchElevated));
        Assert.Equal("PcMonitor.Demo", StartupDecision.InstanceKey(StartupAction.RunDemo));
    }

    [Fact]
    public void Decide_Demo_NeverElevates()
    {
        Assert.Equal(new StartupPlan(StartupAction.RunDemo), StartupDecision.Decide(["--demo"], isElevated: false));
        Assert.Equal(new StartupPlan(StartupAction.RunDemo, DemoHot: true), StartupDecision.Decide(["--DEMO-HOT"], isElevated: false));
        Assert.Equal(StartupAction.RunDemo, StartupDecision.Decide(["--demo"], isElevated: true).Action);
    }

    [Fact]
    public void Decide_Dump_CarriesPath()
    {
        var plan = StartupDecision.Decide(["--dump", @"C:\x.txt"], isElevated: false);

        Assert.Equal(new StartupPlan(StartupAction.Dump, DumpPath: @"C:\x.txt"), plan);
    }

    [Fact]
    public void Decide_DumpWithoutPath_IsIgnored() =>
        Assert.Equal(StartupAction.RunNormal, StartupDecision.Decide(["--dump"], isElevated: true).Action);

    [Fact]
    public void Decide_Tray_SetsStartInTray()
    {
        Assert.Equal(new StartupPlan(StartupAction.RunNormal, StartInTray: true), StartupDecision.Decide(["--tray"], isElevated: true));
        Assert.True(StartupDecision.Decide(["--tray"], isElevated: false).StartInTray);
        Assert.True(StartupDecision.Decide(["--demo", "--TRAY"], isElevated: false).StartInTray);
    }

    [Fact]
    public void Decide_UnknownArguments_AreIgnored() =>
        Assert.Equal(new StartupPlan(StartupAction.RunNormal), StartupDecision.Decide(["--what", "ever"], isElevated: true));

    [Fact]
    public void Build_ContainsTheSettingsThatMatter()
    {
        var xml = StartupTaskXml.Build(@"C:\Program Files\PC Monitor\PcMonitor.exe", @"DESKTOP-1\pat");

        var doc = XDocument.Parse(xml);
        XNamespace ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";
        string Value(string name) => doc.Descendants(ns + name).Single().Value;

        Assert.Equal("PC Monitor", StartupTaskXml.TaskName);
        Assert.Equal(@"C:\Program Files\PC Monitor\PcMonitor.exe", Value("Command"));
        Assert.Equal("--tray", Value("Arguments"));
        Assert.Equal("HighestAvailable", Value("RunLevel"));
        Assert.Equal("InteractiveToken", Value("LogonType"));
        Assert.Equal("PT0S", Value("ExecutionTimeLimit"));
        Assert.Equal("false", Value("DisallowStartIfOnBatteries"));
        Assert.Equal("false", Value("StopIfGoingOnBatteries"));
        Assert.Equal("IgnoreNew", Value("MultipleInstancesPolicy"));
        Assert.Single(doc.Descendants(ns + "LogonTrigger"));
        Assert.All(doc.Descendants(ns + "UserId"), e => Assert.Equal(@"DESKTOP-1\pat", e.Value));
        Assert.Equal(2, doc.Descendants(ns + "UserId").Count());   // the trigger and the principal
    }

    [Fact]
    public void Build_EscapesAmpersandInPath()
    {
        var xml = StartupTaskXml.Build(@"C:\A&B <x>\PcMonitor.exe", "The user");

        XNamespace ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";
        Assert.Equal(@"C:\A&B <x>\PcMonitor.exe", XDocument.Parse(xml).Descendants(ns + "Command").Single().Value);
    }

    // Task Scheduler's default priority (7) is below normal, which would let a render starve the monitor.
    [Fact]
    public void Build_RunsAtNormalPriority()
    {
        var xml = System.Xml.Linq.XDocument.Parse(StartupTaskXml.Build(@"C:\Program Files\PC Monitor\PcMonitor.exe", @"PC\pat"));

        var priority = xml.Descendants().Single(e => e.Name.LocalName == "Priority").Value;
        Assert.Equal("4", priority);
    }

    [Theory]
    [InlineData(@"C:\Program Files\PC Monitor\PcMonitor.exe", true)]
    [InlineData(@"c:\program files\PC Monitor\PcMonitor.exe", true)]
    [InlineData(@"C:\Program Files\PC Monitor\sub\PcMonitor.exe", true)]
    [InlineData(@"C:\Users\pat\PC Monitor\src\PcMonitor.App\bin\Debug\PcMonitor.exe", false)]
    [InlineData(@"C:\Program Files Evil\PcMonitor.exe", false)]
    [InlineData(@"C:\Program Files\..\Users\pat\PcMonitor.exe", false)]
    [InlineData(@"PcMonitor.exe", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void IsProtectedLocation_OnlyUnderProgramFiles(string? exePath, bool expected) =>
        Assert.Equal(expected, StartupTaskXml.IsProtectedLocation(exePath, @"C:\Program Files"));
}
