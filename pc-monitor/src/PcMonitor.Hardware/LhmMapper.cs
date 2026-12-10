using LibreHardwareMonitor.Hardware;
using PcMonitor.Core;

namespace PcMonitor.Hardware;

/// <summary>Maps the sensor engine's types onto the Core model's kinds.</summary>
internal static class LhmMapper
{
    public static HardwareKind Kind(HardwareType type) => type switch
    {
        HardwareType.Motherboard or HardwareType.SuperIO => HardwareKind.Motherboard,
        HardwareType.Cpu => HardwareKind.Cpu,
        HardwareType.GpuNvidia => HardwareKind.GpuNvidia,
        HardwareType.GpuAmd or HardwareType.GpuIntel => HardwareKind.GpuOther,
        HardwareType.Storage => HardwareKind.Storage,
        HardwareType.Memory => HardwareKind.Memory,
        _ => HardwareKind.Other,
    };

    public static ReadingKind Kind(SensorType type) => type switch
    {
        SensorType.Temperature => ReadingKind.Temperature,
        SensorType.Fan => ReadingKind.Fan,
        SensorType.Load => ReadingKind.Load,
        SensorType.Voltage => ReadingKind.Voltage,
        SensorType.Power => ReadingKind.Power,
        SensorType.Clock => ReadingKind.Clock,
        SensorType.Control => ReadingKind.Control,
        SensorType.Level => ReadingKind.Level,
        _ => ReadingKind.Other,
    };
}
