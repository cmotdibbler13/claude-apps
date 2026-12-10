using System.IO;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>Appends problems to %AppData%\PC Monitor\error.log. Never throws.</summary>
internal static class ErrorLog
{
    private static readonly TimeSpan Quiet = TimeSpan.FromMinutes(10);
    private static readonly object Gate = new();
    private static DateTimeOffset _lastOccasional = DateTimeOffset.MinValue;

    public static string FilePath { get; } = Path.Combine(
        Path.GetDirectoryName(SettingsStore.DefaultPath)!, "error.log");

    public static void Write(Exception? ex)
    {
        if (ex is null) return;
        try
        {
            lock (Gate)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
                File.AppendAllText(FilePath, $"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss} {ex}{Environment.NewLine}{Environment.NewLine}");
            }
        }
        catch (Exception)
        {
            // Nothing sensible left to do if even the log cannot be written.
        }
    }

    /// <summary>
    /// For something that can fail on every refresh: at most one entry every ten minutes,
    /// so a problem that repeats every two seconds cannot fill the disk.
    /// </summary>
    public static void WriteOccasionally(Exception ex)
    {
        lock (Gate)
        {
            var now = DateTimeOffset.Now;
            if (now - _lastOccasional < Quiet) return;
            _lastOccasional = now;
        }
        Write(ex);
    }
}
