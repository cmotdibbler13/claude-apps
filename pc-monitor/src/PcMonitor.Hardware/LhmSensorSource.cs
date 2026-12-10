using LibreHardwareMonitor.Hardware;
using LibreHardwareMonitor.Hardware.Storage;
using PcMonitor.Core;

namespace PcMonitor.Hardware;

/// <summary>
/// Reads the machine's sensors through LibreHardwareMonitor. Read-only: nothing here ever
/// writes a fan speed, voltage or any other hardware setting.
/// </summary>
public sealed class LhmSensorSource : ISensorSource
{
    private readonly object _gate = new();
    private readonly Computer _computer;
    private bool _disposed;

    public LhmSensorSource()
    {
        _computer = new Computer
        {
            IsCpuEnabled = true,
            IsGpuEnabled = true,
            IsMotherboardEnabled = true,
            IsStorageEnabled = true,
            IsMemoryEnabled = true,
        };
        _computer.Open();
    }

    public Snapshot Read()
    {
        lock (_gate)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);

            var hardware = new List<HardwareInfo>();
            var readings = new List<SensorReading>();
            foreach (var item in _computer.Hardware)
                Visit(item, parentName: null, hardware, readings);

            return new Snapshot(DateTimeOffset.Now, hardware, readings);
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
            _computer.Close();
        }
    }

    private static void Visit(IHardware item, string? parentName, List<HardwareInfo> hardware, List<SensorReading> readings)
    {
        item.Update();

        var id = item.Identifier.ToString();
        hardware.Add(new HardwareInfo(id, LhmMapper.Kind(item.HardwareType), item.Name, parentName, DriveLetters(item)));

        foreach (var sensor in item.Sensors)
        {
            double? value = sensor.Value is { } v && !float.IsNaN(v) && !float.IsInfinity(v) ? Math.Round(v, 3) : null;
            readings.Add(new SensorReading(id, LhmMapper.Kind(sensor.SensorType), sensor.Name, value));
        }

        foreach (var sub in item.SubHardware)
            Visit(sub, item.Name, hardware, readings);
    }

    /// <summary>"C:" or "D: E:" for a drive, or null when the engine knows no letters for it.</summary>
    private static string? DriveLetters(IHardware item)
    {
        if (item is not StorageDevice device) return null;
        try
        {
            var letters = device.Storage?.Partitions?
                .Where(p => p.DriveLetter is not null)
                .Select(p => char.ToUpperInvariant(p.DriveLetter!.Value))
                .Distinct()
                .Order()
                .Select(c => c + ":")
                .ToList();
            return letters is { Count: > 0 } ? string.Join(" ", letters) : null;
        }
        catch (Exception)
        {
            // Drive letters are a nicety for labelling; never let them break a reading.
            return null;
        }
    }
}
