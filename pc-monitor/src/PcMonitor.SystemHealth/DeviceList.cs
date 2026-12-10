using System.Globalization;
using System.Management;
using PcMonitor.Core;

namespace PcMonitor.SystemHealth;

/// <summary>The devices Windows says are present, each with the driver that runs it.</summary>
internal static class DeviceList
{
    private sealed record Driver(string? Provider, string? Version, DateOnly? Date, bool? Signed);

    /// <summary>A question Windows has not answered in this long has failed: the page then says "not available" instead of waiting for ever.</summary>
    private static readonly TimeSpan Patience = TimeSpan.FromSeconds(60);

    private static ManagementObjectSearcher Ask(string query) =>
        new(new ManagementScope(), new ObjectQuery(query), new System.Management.EnumerationOptions { Timeout = Patience, ReturnImmediately = true, Rewindable = false });

    public static IReadOnlyList<DeviceFact> Read()
    {
        var drivers = new Dictionary<string, Driver>(StringComparer.OrdinalIgnoreCase);
        using (var searcher = Ask("SELECT DeviceID, DriverProviderName, DriverVersion, DriverDate, IsSigned FROM Win32_PnPSignedDriver"))
        using (var results = searcher.Get())
        {
            foreach (var item in results)
            {
                using (item)
                {
                    if (item["DeviceID"] is not string id) continue;
                    drivers[id] = new Driver(
                        Text(item["DriverProviderName"]), Text(item["DriverVersion"]),
                        Date(item["DriverDate"] as string), item["IsSigned"] as bool?);
                }
            }
        }

        var devices = new List<DeviceFact>();
        using (var searcher = Ask("SELECT Name, PNPClass, Service, ConfigManagerErrorCode, PNPDeviceID FROM Win32_PnPEntity WHERE Present = TRUE"))
        using (var results = searcher.Get())
        {
            foreach (var item in results)
            {
                using (item)
                {
                    var id = item["PNPDeviceID"] as string ?? "";
                    drivers.TryGetValue(id, out var driver);
                    devices.Add(new DeviceFact(
                        item["Name"] as string ?? "",
                        item["PNPClass"] as string ?? "",
                        Text(item["Service"]),
                        item["ConfigManagerErrorCode"] is { } code ? Convert.ToInt32(code, CultureInfo.InvariantCulture) : DeviceFact.UnknownProblem,
                        id, driver?.Provider, driver?.Version, driver?.Date, driver?.Signed));
                }
            }
        }
        return devices;
    }

    public static IReadOnlyList<string> ReadDriverServices()
    {
        var names = new List<string>();
        using var searcher = Ask("SELECT Name FROM Win32_SystemDriver");
        using var results = searcher.Get();
        foreach (var item in results)
        {
            using (item)
            {
                if (item["Name"] is string name && name.Length > 0) names.Add(name);
            }
        }
        return names;
    }

    private static string? Text(object? value) => value is string s && !string.IsNullOrWhiteSpace(s) ? s.Trim() : null;

    /// <summary>WMI writes dates as "20261121000000.000000+000"; only the day matters here.</summary>
    private static DateOnly? Date(string? text) =>
        text is { Length: >= 8 }
        && DateOnly.TryParseExact(text[..8], "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
            ? date
            : null;
}
