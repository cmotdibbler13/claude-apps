using System.Xml.Linq;

namespace PcMonitor.Core;

public enum StartupAction { RunNormal, RelaunchElevated, RunLimited, RunDemo, Dump }

public sealed record StartupPlan(
    StartupAction Action,
    bool StartInTray = false,
    string? DumpPath = null,
    bool DemoHot = false,
    bool DemoProblem = false);

/// <summary>Decides what the app does on launch from its arguments and whether it has administrator rights.</summary>
public static class StartupDecision
{
    public static StartupPlan Decide(string[] args, bool isElevated)
    {
        bool Has(string flag) => args.Any(a => string.Equals(a, flag, StringComparison.OrdinalIgnoreCase));

        var tray = Has("--tray");

        var dumpIndex = Array.FindIndex(args, a => string.Equals(a, "--dump", StringComparison.OrdinalIgnoreCase));
        if (dumpIndex >= 0 && dumpIndex + 1 < args.Length)
            return new StartupPlan(StartupAction.Dump, tray, DumpPath: args[dumpIndex + 1]);

        if (Has("--demo-hot")) return new StartupPlan(StartupAction.RunDemo, tray, DemoHot: true);
        if (Has("--demo-problem")) return new StartupPlan(StartupAction.RunDemo, tray, DemoProblem: true);
        if (Has("--demo")) return new StartupPlan(StartupAction.RunDemo, tray);

        if (isElevated) return new StartupPlan(StartupAction.RunNormal, tray);
        if (Has("--no-elevate")) return new StartupPlan(StartupAction.RunLimited, tray);
        return new StartupPlan(StartupAction.RelaunchElevated, tray);
    }

    /// <summary>
    /// The name the "only one copy" rule is kept under. A demo copy shows made-up readings, so it has
    /// its own name and can open next to the real app instead of just bringing the real window forward.
    /// </summary>
    public static string InstanceKey(StartupAction action) =>
        action == StartupAction.RunDemo ? "PcMonitor.Demo" : "PcMonitor";
}

/// <summary>The scheduled task that starts the app at sign-in with administrator rights and no prompt.</summary>
public static class StartupTaskXml
{
    public const string TaskName = "PC Monitor";

    private static readonly XNamespace Ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";

    /// <summary>
    /// The task runs the program with administrator rights at every sign-in, so it may only point at a
    /// program in a folder that itself needs administrator rights to change (Program Files).
    /// </summary>
    public static bool IsProtectedLocation(string? exePath, string programFilesDirectory)
    {
        if (string.IsNullOrWhiteSpace(exePath) || string.IsNullOrWhiteSpace(programFilesDirectory)) return false;
        try
        {
            if (!Path.IsPathFullyQualified(exePath)) return false;
            var full = Path.GetFullPath(exePath);
            var root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(programFilesDirectory)) + Path.DirectorySeparatorChar;
            return full.StartsWith(root, StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return false;
        }
    }

    public static string Build(string exePath, string userId)
    {
        var task = new XElement(Ns + "Task",
            new XAttribute("version", "1.2"),
            new XElement(Ns + "RegistrationInfo",
                new XElement(Ns + "Description", "Starts PC Monitor in the tray at sign-in.")),
            new XElement(Ns + "Triggers",
                new XElement(Ns + "LogonTrigger",
                    new XElement(Ns + "Enabled", "true"),
                    new XElement(Ns + "UserId", userId))),
            new XElement(Ns + "Principals",
                new XElement(Ns + "Principal",
                    new XAttribute("id", "Author"),
                    new XElement(Ns + "UserId", userId),
                    new XElement(Ns + "LogonType", "InteractiveToken"),
                    new XElement(Ns + "RunLevel", "HighestAvailable"))),
            new XElement(Ns + "Settings",
                new XElement(Ns + "MultipleInstancesPolicy", "IgnoreNew"),
                new XElement(Ns + "DisallowStartIfOnBatteries", "false"),
                new XElement(Ns + "StopIfGoingOnBatteries", "false"),
                new XElement(Ns + "AllowHardTerminate", "true"),
                new XElement(Ns + "StartWhenAvailable", "false"),
                new XElement(Ns + "AllowStartOnDemand", "true"),
                new XElement(Ns + "Enabled", "true"),
                new XElement(Ns + "Hidden", "false"),
                // The default limit of 72 hours would close the app after three days.
                new XElement(Ns + "ExecutionTimeLimit", "PT0S"),
                new XElement(Ns + "Priority", "4")),
            new XElement(Ns + "Actions",
                new XAttribute("Context", "Author"),
                new XElement(Ns + "Exec",
                    new XElement(Ns + "Command", exePath),
                    new XElement(Ns + "Arguments", "--tray"))));

        return new XDeclaration("1.0", "UTF-16", null) + Environment.NewLine + task;
    }
}
