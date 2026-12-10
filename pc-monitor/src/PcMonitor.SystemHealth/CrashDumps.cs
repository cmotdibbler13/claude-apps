namespace PcMonitor.SystemHealth;

/// <summary>When each small crash-dump file Windows has kept was written. The files themselves are never opened.</summary>
internal static class CrashDumps
{
    public static IReadOnlyList<DateTimeOffset> Read()
    {
        var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Minidump");
        try
        {
            return new DirectoryInfo(folder)
                .EnumerateFiles("*.dmp")
                .Select(f => new DateTimeOffset(f.LastWriteTime))
                .OrderBy(t => t)
                .ToList();
        }
        catch (DirectoryNotFoundException)
        {
            return [];   // Windows only makes the folder after the first crash
        }
    }
}
