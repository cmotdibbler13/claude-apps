namespace PcMonitor.Core;

/// <summary>
/// A canned snapshot shaped like Whitebox-4 (values from the sensor test of 2026-12-06).
/// Used by the tests and by the app's --demo mode. Drive letters are illustrative.
/// </summary>
public static class SampleData
{
    public static Snapshot Whitebox(DateTimeOffset time, bool hotCpu = false)
    {
        const string board = "ASUS ROG CROSSHAIR X870E HERO";
        var hardware = new List<HardwareInfo>();
        var readings = new List<SensorReading>();

        void Add(HardwareInfo hw, params (ReadingKind Kind, string Name, double Value)[] sensors)
        {
            hardware.Add(hw);
            readings.AddRange(sensors.Select(s => new SensorReading(hw.Id, s.Kind, s.Name, s.Value)));
        }

        Add(new HardwareInfo("/motherboard", HardwareKind.Motherboard, board));

        Add(new HardwareInfo("/lpc/nct6701d/0", HardwareKind.Motherboard, "Nuvoton NCT6701D", ParentName: board),
            (ReadingKind.Temperature, "Motherboard", 38),
            (ReadingKind.Fan, "AIO Pump", 2242),
            (ReadingKind.Fan, "CPU Fan", 980),
            (ReadingKind.Fan, "Water Pump", 0),
            (ReadingKind.Voltage, "+12V", 12.1));

        Add(new HardwareInfo("/amdcpu/0", HardwareKind.Cpu, "AMD Ryzen 9 9950X3D"),
            (ReadingKind.Temperature, "Core (Tctl/Tdie)", hotCpu ? 95 : 63.4),
            (ReadingKind.Temperature, "CCD1 (Tdie)", 57.5),
            (ReadingKind.Temperature, "CCD2 (Tdie)", 51.4),
            (ReadingKind.Load, "CPU Total", 13.8));
        readings.AddRange(PerCore("/amdcpu/0", hotCpu));

        Add(new HardwareInfo("/gpu-nvidia/0", HardwareKind.GpuNvidia, "NVIDIA GeForce RTX 4060 Ti"),
            (ReadingKind.Temperature, "GPU Core", 56),
            (ReadingKind.Temperature, "GPU Hot Spot", 71.7),
            (ReadingKind.Load, "GPU Core", 0),
            (ReadingKind.Fan, "GPU Fan 1", 0),
            (ReadingKind.Fan, "GPU Fan 2", 0));

        Add(new HardwareInfo("/gpu-amd/0", HardwareKind.GpuOther, "AMD Radeon(TM) Graphics"),
            (ReadingKind.Temperature, "GPU VR SoC", 48));

        Add(new HardwareInfo("/nvme/0", HardwareKind.Storage, "Lexar SSD NM790 4TB", DriveLetters: "F:"),
            (ReadingKind.Temperature, "Composite Temperature", 59),
            (ReadingKind.Temperature, "Temperature #1", 58.9),
            (ReadingKind.Temperature, "Warning Temperature", 89),
            (ReadingKind.Temperature, "Critical Temperature", 94),
            (ReadingKind.Level, "Life", 99));

        Add(new HardwareInfo("/nvme/1", HardwareKind.Storage, "SOLIDIGM SSDPFKNU020TZ", DriveLetters: "D:"),
            (ReadingKind.Temperature, "Composite Temperature", 43),
            (ReadingKind.Temperature, "Warning Temperature", 76),
            (ReadingKind.Temperature, "Critical Temperature", 79));

        Add(new HardwareInfo("/nvme/2", HardwareKind.Storage, "SOLIDIGM SSDPFKNU020TZ", DriveLetters: "E:"),
            (ReadingKind.Temperature, "Composite Temperature", 46),
            (ReadingKind.Temperature, "Warning Temperature", 76),
            (ReadingKind.Temperature, "Critical Temperature", 79));

        Add(new HardwareInfo("/nvme/3", HardwareKind.Storage, "Lexar SSD THOR PRO 1TB", DriveLetters: "C:"),
            (ReadingKind.Temperature, "Composite Temperature", 43),
            (ReadingKind.Temperature, "Warning Temperature", 89),
            (ReadingKind.Temperature, "Critical Temperature", 94));

        (string Name, double Temp)[] sticks =
        [
            ("Crucial Technology - CP16G60C36U5W.M8D1 (#0)", 39.5),
            ("Corsair - CMK5X16G1B52C40A2 (#1)", 38.25),
            ("Crucial Technology - CP16G60C36U5W.M8D1 (#2)", 37.75),
            ("Corsair - CMK5X16G1B52C40A2 (#3)", 36.75),
        ];
        for (var i = 0; i < sticks.Length; i++)
        {
            Add(new HardwareInfo($"/memory/dimm/{i}", HardwareKind.Memory, sticks[i].Name),
                (ReadingKind.Temperature, $"DIMM #{i}", sticks[i].Temp),
                (ReadingKind.Temperature, "Thermal Sensor High Limit", 55),
                (ReadingKind.Temperature, "Thermal Sensor Critical High Limit", 85));
        }

        return new Snapshot(time, hardware, readings);
    }

    /// <summary>
    /// Each core's speed and each thread's load. Calm: core 1 is doing a little work and the rest
    /// are idling. Hot: every core flat out, the speed half (9-16) clocking higher than the cache half.
    /// </summary>
    private static IEnumerable<SensorReading> PerCore(string cpuId, bool hot)
    {
        for (var core = 1; core <= 16; core++)
        {
            double speed = hot ? (core <= 8 ? 5100 : 5600) : core == 1 ? 4900 : 3000 + core % 4 * 100;
            yield return new SensorReading(cpuId, ReadingKind.Clock, $"Core #{core}", speed);
            yield return new SensorReading(cpuId, ReadingKind.Clock, $"Core #{core} (Effective)", hot ? speed : 200);
        }

        for (var thread = 1; thread <= 32; thread++)
        {
            double load = hot ? 97 + thread % 4 : thread <= 2 ? 12 : 1 + thread % 4;
            yield return new SensorReading(cpuId, ReadingKind.Load, $"CPU Core #{thread}", load);
        }
    }
}
