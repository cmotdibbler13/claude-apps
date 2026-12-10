using PcMonitor.Core;

namespace PcMonitor.SystemHealth;

/// <summary>
/// The real answers about devices and drivers, from Windows. Reads only: nothing here updates,
/// disables or restarts a driver, and nothing clears or writes a log.
/// </summary>
public sealed class WindowsDriverFacts : IDriverFacts
{
    public IReadOnlyList<DeviceFact> ReadDevices() => DeviceList.Read();

    public IReadOnlyList<string> ReadDriverServices() => DeviceList.ReadDriverServices();

    public IReadOnlyList<LogEntry> ReadSystemLog(DateTimeOffset since) => SystemLog.Read(since);

    public IReadOnlyList<DateTimeOffset> ReadCrashDumps() => CrashDumps.Read();
}
