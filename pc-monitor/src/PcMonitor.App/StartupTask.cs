using System.Diagnostics;
using System.IO;
using System.Security.Principal;
using System.Text;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>
/// "Start with Windows": a scheduled task that starts the app at sign-in with administrator
/// rights, so there is no approval prompt each time. Creating or removing it needs those rights.
/// </summary>
internal static class StartupTask
{
    public static bool IsEnabled() => Run("/Query", "/TN", StartupTaskXml.TaskName) == 0;

    public static bool Enable(string exePath)
    {
        // Never register a copy that could be replaced without administrator rights.
        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        if (!StartupTaskXml.IsProtectedLocation(exePath, programFiles)) return false;

        using var identity = WindowsIdentity.GetCurrent();
        var xml = StartupTaskXml.Build(exePath, identity.Name);

        var file = Path.Combine(Path.GetTempPath(), $"pcmonitor-task-{Guid.NewGuid():N}.xml");
        try
        {
            File.WriteAllText(file, xml, Encoding.Unicode);   // schtasks expects UTF-16
            return Run("/Create", "/TN", StartupTaskXml.TaskName, "/XML", file, "/F") == 0;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
        finally
        {
            try
            {
                File.Delete(file);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
            }
        }
    }

    public static bool Disable() => Run("/Delete", "/TN", StartupTaskXml.TaskName, "/F") == 0;

    private static int Run(params string[] args)
    {
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"))
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        foreach (var arg in args) start.ArgumentList.Add(arg);

        try
        {
            using var process = Process.Start(start);
            if (process is null) return -1;
            process.StandardOutput.ReadToEnd();
            process.StandardError.ReadToEnd();
            return process.WaitForExit(15000) ? process.ExitCode : -1;
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return -1;
        }
    }
}
