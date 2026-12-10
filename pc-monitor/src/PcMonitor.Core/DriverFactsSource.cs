namespace PcMonitor.Core;

/// <summary>
/// What only Windows can say about devices and their drivers. Reading is all it does.
/// Any member may throw (a refused query, an unreadable log); callers go through DriverFactsGatherer.
/// </summary>
public interface IDriverFacts
{
    /// <summary>The devices that are present now.</summary>
    IReadOnlyList<DeviceFact> ReadDevices();

    /// <summary>The names of the kernel driver services that are installed.</summary>
    IReadOnlyList<string> ReadDriverServices();

    /// <summary>System-log entries at warning level or worse since the given time, plus the start-up driver entries at any level.</summary>
    IReadOnlyList<LogEntry> ReadSystemLog(DateTimeOffset since);

    /// <summary>When each crash-dump file Windows has kept was written, however old.</summary>
    IReadOnlyList<DateTimeOffset> ReadCrashDumps();
}

/// <summary>
/// Reads the facts without ever throwing. A reader that fails becomes null, which the page shows
/// as "not available" for the rows that needed it; the others carry on.
/// </summary>
public static class DriverFactsGatherer
{
    public static DriverFacts Read(IDriverFacts drivers, ISystemFacts system, DateTimeOffset now, Action<Exception>? report = null)
    {
        var since = now.AddDays(-DriverWindow.HistoryDays);
        return new DriverFacts(
            Try(drivers.ReadDevices, report),
            Try(drivers.ReadDriverServices, report),
            Try(() => drivers.ReadSystemLog(since), report),
            Try(drivers.ReadCrashDumps, report),
            Try(() => system.ReadHardwareErrors(since), report),
            now);
    }

    private static T? Try<T>(Func<T> read, Action<Exception>? report) where T : class
    {
        try
        {
            return read();
        }
        catch (Exception ex)
        {
            try
            {
                report?.Invoke(ex);
            }
            catch (Exception)
            {
                // Reporting is best effort.
            }
            return null;
        }
    }
}
