using System.Text.RegularExpressions;

namespace PcMonitor.Core;

/// <summary>Turns a snapshot of every sensor into the four rows of the main screen.</summary>
public static partial class Summarizer
{
    [GeneratedRegex(@"^DIMM #\d+$")]
    private static partial Regex MemoryStickTemperature();

    /// <returns>Always four rows, in PartId order.</returns>
    public static IReadOnlyList<PartRow> Summarize(Snapshot snapshot, Limits limits)
    {
        var view = new View(snapshot);
        return
        [
            Processor(view, limits),
            Graphics(view, limits),
            Motherboard(view, limits),
            Drives(view, limits),
        ];
    }

    private static PartRow Processor(View v, Limits limits)
    {
        var temp = v.First(HardwareKind.Cpu, ReadingKind.Temperature, "Core (Tctl/Tdie)");
        var load = v.First(HardwareKind.Cpu, ReadingKind.Load, "CPU Total");
        return Row(PartId.Processor, "Processor", v.ModelOf(HardwareKind.Cpu),
            [new Gauge("cpu.temp", "", temp, "°C", limits.Cpu.Classify(temp))],
            [new Gauge("cpu.load", "load", load, "%", Level.None)]);
    }

    private static PartRow Graphics(View v, Limits limits)
    {
        // Only the NVIDIA card counts; the processor's built-in Radeon graphics is ignored here.
        var temp = v.First(HardwareKind.GpuNvidia, ReadingKind.Temperature, "GPU Core");
        var load = v.First(HardwareKind.GpuNvidia, ReadingKind.Load, "GPU Core");
        var fans = v.Values(HardwareKind.GpuNvidia, ReadingKind.Fan).Cast<double?>().DefaultIfEmpty(null).Max();
        return Row(PartId.Graphics, "Graphics", v.ModelOf(HardwareKind.GpuNvidia),
            [new Gauge("gpu.temp", "", temp, "°C", limits.Gpu.Classify(temp))],
            [
                new Gauge("gpu.load", "load", load, "%", Level.None),
                new Gauge("gpu.fans", "fans", fans, "rpm", Level.None),
            ]);
    }

    private static PartRow Motherboard(View v, Limits limits)
    {
        var temp = v.First(HardwareKind.Motherboard, ReadingKind.Temperature, "Motherboard");
        var pump = v.First(HardwareKind.Motherboard, ReadingKind.Fan, "AIO Pump");
        var pumpLevel = pump switch
        {
            null => Level.None,
            <= 0 => Level.Red,
            _ => Level.Green,
        };
        var memory = v.Named(HardwareKind.Memory, ReadingKind.Temperature)
            .Where(r => MemoryStickTemperature().IsMatch(r.Name))
            .Select(r => (double?)r.Value)
            .DefaultIfEmpty(null)
            .Max();

        return Row(PartId.Motherboard, "Motherboard", v.ModelOf(HardwareKind.Motherboard),
            [new Gauge("board.temp", "", temp, "°C", limits.Motherboard.Classify(temp))],
            [
                new Gauge("board.pump", "pump", pump, "rpm", pumpLevel),
                new Gauge("board.memory", "memory", memory, "°C", limits.Memory.Classify(memory)),
            ]);
    }

    private static PartRow Drives(View v, Limits limits)
    {
        var drives = v.Snapshot.Hardware.Where(h => h.Kind == HardwareKind.Storage).ToList();
        var labels = DriveNamer.Label(drives);

        var gauges = drives
            .Select(d =>
            {
                var temps = v.OnHardware(d.Id, ReadingKind.Temperature).ToList();
                double? ByName(string name) =>
                    temps.Where(r => r.Name == name).Select(r => (double?)r.Value).FirstOrDefault();

                var composite = ByName("Composite Temperature")
                    ?? temps.Where(r => !r.Name.Contains("Warning", StringComparison.OrdinalIgnoreCase)
                                     && !r.Name.Contains("Critical", StringComparison.OrdinalIgnoreCase))
                            .Select(r => (double?)r.Value)
                            .DefaultIfEmpty(null)
                            .Max();
                var warning = ByName("Warning Temperature");
                return new Gauge("drive:" + d.Id, labels[d.Id], composite, "°C",
                    limits.ForDrive(warning).Classify(composite));
            })
            .OrderBy(g => g.Label, StringComparer.Ordinal)
            .ToList();

        return Row(PartId.Drives, "Drives", "", gauges, []);
    }

    private static PartRow Row(PartId part, string title, string model, IReadOnlyList<Gauge> main, IReadOnlyList<Gauge> supporting)
    {
        var level = main.Concat(supporting).Select(g => g.Level).DefaultIfEmpty(Level.None).Max();
        return new PartRow(part, title, model, main, supporting, level);
    }

    /// <summary>
    /// A snapshot with missing, NaN and impossible values removed, indexed for lookup.
    /// A sensor the driver cannot reach reports a temperature of 0 rather than nothing, and no part
    /// of a running PC is at 0 °C or below, so those count as missing instead of as a healthy reading.
    /// </summary>
    private sealed class View
    {
        private readonly Dictionary<string, HardwareInfo> _hardware;
        private readonly List<(HardwareInfo Hardware, ReadingKind Kind, string Name, double Value)> _readings = [];

        public View(Snapshot snapshot)
        {
            Snapshot = snapshot;
            _hardware = snapshot.Hardware.GroupBy(h => h.Id).ToDictionary(g => g.Key, g => g.First());
            foreach (var r in snapshot.Readings)
            {
                if (r.Value is not { } value || double.IsNaN(value)) continue;
                if (r.Kind == ReadingKind.Temperature && value <= 0) continue;
                if (_hardware.TryGetValue(r.HardwareId, out var hw)) _readings.Add((hw, r.Kind, r.Name, value));
            }
        }

        public Snapshot Snapshot { get; }

        public IEnumerable<(string Name, double Value)> Named(HardwareKind hardware, ReadingKind kind) =>
            _readings.Where(r => r.Hardware.Kind == hardware && r.Kind == kind).Select(r => (r.Name, r.Value));

        public IEnumerable<double> Values(HardwareKind hardware, ReadingKind kind) =>
            Named(hardware, kind).Select(r => r.Value);

        public double? First(HardwareKind hardware, ReadingKind kind, string name) =>
            Named(hardware, kind).Where(r => r.Name == name).Select(r => (double?)r.Value).FirstOrDefault();

        public IEnumerable<(string Name, double Value)> OnHardware(string hardwareId, ReadingKind kind) =>
            _readings.Where(r => r.Hardware.Id == hardwareId && r.Kind == kind).Select(r => (r.Name, r.Value));

        /// <summary>The name of the top-level device of this kind (not a sub-device), or empty.</summary>
        public string ModelOf(HardwareKind kind) =>
            Snapshot.Hardware.FirstOrDefault(h => h.Kind == kind && h.ParentName is null)?.Name ?? "";
    }
}
