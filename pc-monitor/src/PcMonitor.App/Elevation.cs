using System.ComponentModel;
using System.Diagnostics;
using System.Security.Principal;

namespace PcMonitor.App;

internal static class Elevation
{
    public static bool IsElevated { get; } = CheckElevated();

    /// <summary>
    /// Starts a second copy of the app with administrator rights (Windows shows its approval prompt).
    /// Returns false if the prompt is declined or the copy cannot be started.
    /// </summary>
    public static bool TryRelaunchElevated(string[] args)
    {
        var exe = Environment.ProcessPath;
        if (exe is null) return false;

        var start = new ProcessStartInfo(exe)
        {
            UseShellExecute = true,
            Verb = "runas",
            WorkingDirectory = AppContext.BaseDirectory,
        };
        foreach (var arg in args) start.ArgumentList.Add(arg);

        try
        {
            using var process = Process.Start(start);
            return process is not null;
        }
        catch (Win32Exception)
        {
            // 1223 = the approval prompt was declined. Anything else is treated the same way.
            return false;
        }
        catch (InvalidOperationException)
        {
            return false;
        }
    }

    private static bool CheckElevated()
    {
        using var identity = WindowsIdentity.GetCurrent();
        return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
    }
}
