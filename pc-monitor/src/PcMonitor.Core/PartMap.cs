namespace PcMonitor.Core;

/// <summary>
/// Which part each device belongs to, and which part each driver serves. Built from the devices
/// that are present, so a driver only "belongs" to a part while it is running something there.
/// </summary>
public sealed class PartMap
{
    private static readonly Dictionary<string, Part> Classes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Display"] = Part.Graphics,
        ["Monitor"] = Part.Graphics,
        ["DiskDrive"] = Part.Drives,
        ["CDROM"] = Part.Drives,
        ["SCSIAdapter"] = Part.Drives,
        ["HDC"] = Part.Drives,
        ["Volume"] = Part.Drives,
        ["Net"] = Part.Network,
        ["Bluetooth"] = Part.Network,
        ["MEDIA"] = Part.Sound,
        ["AudioEndpoint"] = Part.Sound,
        ["AudioProcessingObject"] = Part.Sound,
    };

    private readonly Dictionary<string, Part> _services;

    private PartMap(Dictionary<string, Part> services) => _services = services;

    public static PartMap From(IReadOnlyList<DeviceFact> devices)
    {
        var services = new Dictionary<string, Part>(StringComparer.OrdinalIgnoreCase);
        foreach (var device in devices)
        {
            if (string.IsNullOrWhiteSpace(device.Service)) continue;
            var part = PartOfClass(device.DeviceClass);

            // A driver that serves devices in two parts belongs to the first of them.
            if (!services.TryGetValue(device.Service, out var known) || part < known) services[device.Service] = part;
        }
        return new PartMap(services);
    }

    /// <summary>The part a Windows device class belongs to; anything not listed is "Other".</summary>
    public static Part PartOfClass(string? deviceClass) =>
        deviceClass is not null && Classes.TryGetValue(deviceClass, out var part) ? part : Part.Other;

    /// <summary>The part a log entry's source belongs to, or null when no present device uses a driver of that name.</summary>
    public Part? PartOfSource(string source) =>
        !string.IsNullOrWhiteSpace(source) && _services.TryGetValue(source, out var part) ? part : null;

    /// <summary>Software-only devices (VPN adapters and the like), which Windows lists under ROOT or SWD.</summary>
    public static bool IsVirtual(DeviceFact device) =>
        device.InstanceId.StartsWith(@"ROOT\", StringComparison.OrdinalIgnoreCase)
        || device.InstanceId.StartsWith(@"SWD\", StringComparison.OrdinalIgnoreCase);

    /// <summary>True when the driver comes from the device's maker rather than being one of Windows' own.</summary>
    public static bool IsMakerDriver(DeviceFact device) =>
        !string.IsNullOrWhiteSpace(device.Provider)
        && !device.Provider.TrimStart().StartsWith("Microsoft", StringComparison.OrdinalIgnoreCase);
}
