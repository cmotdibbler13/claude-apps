using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

/// <summary>Which of the Drivers page's sources a test wants to be unreadable.</summary>
[Flags]
public enum Missing { Nothing = 0, Devices = 1, Services = 2, Log = 4, Dumps = 8, Hardware = 16 }

/// <summary>Test helpers for the Drivers page rules: a PC shaped like Whitebox-4 on 6 December 2026.</summary>
internal static class DriverSnap
{
    public static readonly DateTimeOffset Now = new(2026, 12, 6, 12, 40, 0, TimeSpan.Zero);

    public static readonly string[] Services =
    [
        "disk", "cdrom", "stornvme", "nvlddmkm", "amduw23g", "e2fnexpress", "rt26cx21", "tapnordvpn",
        "RtkUsbAD_2433", "USBXHCI", "Tcpip", "Volsnap",
    ];

    public static DateTimeOffset At(int month, int day, int hour = 12, int minute = 0) =>
        new(2026, month, day, hour, minute, 0, TimeSpan.Zero);

    public static DeviceFact Device(
        string name, string cls, string? service, int code = 0, string id = @"PCI\X",
        string? provider = "Microsoft", string? version = null, DateOnly? date = null, bool? signed = true) =>
        new(name, cls, service, code, id, provider, version, date, signed);

    public static LogEntry Error(string source, int id, DateTimeOffset time, string? message = null) =>
        new(time, source, id, 2, message);

    public static LogEntry Warning(string source, int id, DateTimeOffset time, string? message = null) =>
        new(time, source, id, 3, message);

    public static List<DeviceFact> Whitebox() =>
    [
        Device("NVIDIA GeForce RTX 4060 Ti", "Display", "nvlddmkm", id: @"PCI\VEN_10DE", provider: "NVIDIA", version: "32.0.16.2140", date: new DateOnly(2026, 11, 21)),
        Device("AMD Radeon(TM) Graphics", "Display", "amduw23g", id: @"PCI\VEN_1002", provider: "Advanced Micro Devices, Inc.", version: "32.0.21044.64", date: new DateOnly(2026, 11, 22)),
        Device("Lexar SSD NM790 4TB", "DiskDrive", "disk", id: @"SCSI\DISK"),
        Device("USB DISK 3.0 USB Device", "CDROM", "cdrom", id: @"USBSTOR\CDROM"),
        Device("Standard NVM Express Controller", "SCSIAdapter", "stornvme", id: @"PCI\VEN_NVME"),
        Device("Intel(R) Ethernet Controller I226-V", "Net", "e2fnexpress", id: @"PCI\VEN_8086", provider: "Intel", version: "2.1.5.7", date: new DateOnly(2025, 3, 9)),
        Device("Realtek Gaming 5GbE Family Controller", "Net", "rt26cx21", id: @"PCI\VEN_10EC", provider: "Realtek", version: "1126.21.901.2024", date: new DateOnly(2024, 3, 9)),
        Device("TAP-NordVPN Windows Adapter V9", "Net", "tapnordvpn", id: @"ROOT\NET\0000", provider: "TAP-NordVPN Windows Provider V9", version: "9.24.2.601", date: new DateOnly(2019, 9, 27)),
        Device("Realtek USB Audio", "MEDIA", "RtkUsbAD_2433", id: @"USB\VID_0B05", provider: "Realtek Semiconductor Corp.", version: "6.4.0.2433", date: new DateOnly(2024, 11, 5)),
        Device("USB xHCI Compliant Host Controller", "USB", "USBXHCI", id: @"PCI\VEN_1022"),
    ];

    /// <summary>Whitebox's devices with one of them changed.</summary>
    public static List<DeviceFact> WhiteboxWith(string name, Func<DeviceFact, DeviceFact> change) =>
        Whitebox().Select(d => d.Name == name ? change(d) : d).ToList();

    public static DriverFacts Facts(
        IReadOnlyList<DeviceFact>? devices = null, IReadOnlyList<string>? services = null,
        IReadOnlyList<LogEntry>? log = null, IReadOnlyList<DateTimeOffset>? dumps = null,
        IReadOnlyList<HardwareErrorEvent>? hardware = null, Missing missing = Missing.Nothing) =>
        new(
            missing.HasFlag(Missing.Devices) ? null : devices ?? Whitebox(),
            missing.HasFlag(Missing.Services) ? null : services ?? Services,
            missing.HasFlag(Missing.Log) ? null : log ?? [],
            missing.HasFlag(Missing.Dumps) ? null : dumps ?? [],
            missing.HasFlag(Missing.Hardware) ? null : hardware ?? [],
            Now);

    /// <summary>The same entry, count times, each a second after the last, ending at the given time.</summary>
    public static IEnumerable<LogEntry> Repeat(LogEntry last, int count) =>
        Enumerable.Range(0, count).Select(i => last with { Time = last.Time.AddSeconds(i - (count - 1)) });
}

/// <summary>Log entries as Whitebox-4 held them on 6 December 2026.</summary>
internal static class DriverLogs
{
    /// <summary>Nine NVIDIA driver errors: five in late November, four in the last week.</summary>
    public static List<LogEntry> Graphics() =>
    [
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(11, 20)),
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(11, 23)),
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(11, 27)),
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(11, 27, 13)),
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(11, 28)),
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(12, 3)),
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(12, 4, 9)),
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(12, 4, 20)),
        DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(12, 4, 23, 11)),
    ];

    /// <summary>1,176 bad blocks on 17 November and two more, from the CD driver, on 5 December.</summary>
    public static List<LogEntry> Drives() =>
    [
        .. DriverSnap.Repeat(DriverSnap.Error("disk", 7, DriverSnap.At(11, 17, 15, 1), @"The device, \Device\Harddisk3\DR9, has a bad block."), 1176),
        DriverSnap.Error("cdrom", 7, DriverSnap.At(12, 5, 22, 19).AddSeconds(-4), @"The device, \Device\CdRom0, has a bad block."),
        DriverSnap.Error("cdrom", 7, DriverSnap.At(12, 5, 22, 19), @"The device, \Device\CdRom0, has a bad block."),
    ];

    public static DriverRow Row(this IReadOnlyList<DriverRow> rows, string title) => rows.Single(r => r.Title == title);
}
