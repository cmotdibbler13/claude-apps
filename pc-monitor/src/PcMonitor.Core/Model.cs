namespace PcMonitor.Core;

public enum HardwareKind { Motherboard, Cpu, GpuNvidia, GpuOther, Storage, Memory, Other }

public enum ReadingKind { Temperature, Fan, Load, Voltage, Power, Clock, Control, Level, Other }

/// <summary>
/// One device the sensor engine found. A sub-device of the motherboard (its sensor chip)
/// has Kind = Motherboard and ParentName set to the board's name.
/// </summary>
public sealed record HardwareInfo(
    string Id,
    HardwareKind Kind,
    string Name,
    string? ParentName = null,
    string? DriveLetters = null);

public sealed record SensorReading(string HardwareId, ReadingKind Kind, string Name, double? Value);

public sealed record Snapshot(
    DateTimeOffset Time,
    IReadOnlyList<HardwareInfo> Hardware,
    IReadOnlyList<SensorReading> Readings);

public interface ISensorSource : IDisposable
{
    Snapshot Read();
}
