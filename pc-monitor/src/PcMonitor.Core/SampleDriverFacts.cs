namespace PcMonitor.Core;

/// <summary>
/// Canned driver facts shaped like Whitebox-4, for the tests and the app's demo modes. Healthy by
/// default. problem: recent and earlier graphics-driver errors, a device with no driver, and a
/// blue-screen crash yesterday, so every colour the page can show is on screen at once.
/// </summary>
public sealed class SampleDriverFacts(bool problem = false, DateTimeOffset? now = null) : IDriverFacts
{
    private DateTimeOffset Now => now ?? DateTimeOffset.Now;

    public IReadOnlyList<DeviceFact> ReadDevices()
    {
        List<DeviceFact> devices =
        [
            new("NVIDIA GeForce RTX 4060 Ti", "Display", "nvlddmkm", 0, @"PCI\VEN_10DE", "NVIDIA", "32.0.16.2140", new DateOnly(2026, 11, 21), true),
            new("AMD Radeon(TM) Graphics", "Display", "amduw23g", 0, @"PCI\VEN_1002", "Advanced Micro Devices, Inc.", "32.0.21044.64", new DateOnly(2026, 11, 22), true),
            new("Lexar SSD NM790 4TB", "DiskDrive", "disk", 0, @"SCSI\DISK", "Microsoft", null, null, true),
            new("Standard NVM Express Controller", "SCSIAdapter", "stornvme", 0, @"PCI\VEN_NVME", "Microsoft", null, null, true),
            new("Intel(R) Ethernet Controller I226-V", "Net", "e2fnexpress", 0, @"PCI\VEN_8086", "Intel", "2.1.5.7", new DateOnly(2025, 3, 9), true),
            new("Realtek Gaming 5GbE Family Controller", "Net", "rt26cx21", 0, @"PCI\VEN_10EC", "Realtek", "1126.21.901.2024", new DateOnly(2024, 3, 9), true),
            new("TAP-NordVPN Windows Adapter V9", "Net", "tapnordvpn", 0, @"ROOT\NET\0000", "TAP-NordVPN Windows Provider V9", "9.24.2.601", new DateOnly(2019, 9, 27), true),
            new("Realtek USB Audio", "MEDIA", "RtkUsbAD_2433", 0, @"USB\VID_0B05", "Realtek Semiconductor Corp.", "6.4.0.2433", new DateOnly(2024, 11, 5), true),
            new("USB xHCI Compliant Host Controller", "USB", "USBXHCI", 0, @"PCI\VEN_1022", "Microsoft", null, null, true),
        ];
        if (problem) devices.Add(new DeviceFact("", "", null, 28, @"USB\VID_0000"));
        return devices;
    }

    public IReadOnlyList<string> ReadDriverServices() =>
        ["disk", "stornvme", "nvlddmkm", "amduw23g", "e2fnexpress", "rt26cx21", "tapnordvpn", "RtkUsbAD_2433", "USBXHCI", "Tcpip", "Volsnap"];

    public IReadOnlyList<LogEntry> ReadSystemLog(DateTimeOffset since)
    {
        var at = Now;
        List<LogEntry> log =
        [
            new(at.AddHours(-5), "Service Control Manager", 7026, 4, "dam wesp"),
            new(at.AddHours(-5), "e2fnexpress", 27, 3, "Intel(R) Ethernet Controller I226-V\r\nNetwork link is disconnected."),
        ];
        if (problem)
        {
            log.AddRange(Enumerable.Range(0, 4).Select(i => new LogEntry(at.AddDays(-2).AddMinutes(-20 * i), "nvlddmkm", 153, 2)));
            log.AddRange(Enumerable.Range(0, 5).Select(i => new LogEntry(at.AddDays(-10 - (1.5 * i)), "nvlddmkm", 153, 2)));
            log.Add(new LogEntry(at.AddDays(-1), "Microsoft-Windows-WER-SystemErrorReporting", 1001, 2));
        }
        return log.Where(e => e.Time >= since).ToList();
    }

    public IReadOnlyList<DateTimeOffset> ReadCrashDumps() =>
        problem ? [Now.AddDays(-135), Now.AddDays(-1).AddMinutes(2)] : [Now.AddDays(-135)];
}
