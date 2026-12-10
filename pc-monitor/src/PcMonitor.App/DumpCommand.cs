using System.Globalization;
using System.IO;
using System.Text;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>--dump &lt;file&gt;: write what the app would show, plus every raw reading, then exit. For checking the hardware layer.</summary>
internal static class DumpCommand
{
    public static int Run(string path, Func<ISensorSource> createSource, Limits limits, ISystemFacts facts, IDriverFacts drivers)
    {
        var text = new StringBuilder();
        try
        {
            using var source = createSource();

            // Read twice: load and speed sensors need two samples to give a real value.
            source.Read();
            Thread.Sleep(1500);
            var snapshot = source.Read();

            text.AppendLine($"PC Monitor dump {snapshot.Time:yyyy-MM-dd HH:mm:ss}  elevated={Elevation.IsElevated}");
            foreach (var row in Summarizer.Summarize(snapshot, limits))
            {
                var gauges = row.Main.Concat(row.Supporting).Select(g => $"{GaugeFormatter.Format(g)} [{g.Level}]");
                text.AppendLine($"{row.Title,-12} {row.Model,-32} {string.Join("   ", gauges)}");
            }

            text.AppendLine();
            var names = snapshot.Hardware.GroupBy(h => h.Id).ToDictionary(g => g.Key, g => g.First());
            foreach (var hw in snapshot.Hardware)
                text.AppendLine($"hardware\t{hw.Kind}\t{hw.Name}\t{hw.Id}\tparent={hw.ParentName}\tletters={hw.DriveLetters}");
            foreach (var r in snapshot.Readings)
            {
                var value = r.Value?.ToString("0.###", CultureInfo.InvariantCulture) ?? "";
                text.AppendLine($"{r.Kind}\t{names[r.HardwareId].Name}\t{r.Name}\t{value}");
            }

            text.AppendLine();
            try
            {
                AppendFacts(text, snapshot, limits, facts);
            }
            catch (Exception ex)
            {
                text.AppendLine("ERROR: " + ex);   // the sensor section above is still worth having
            }

            text.AppendLine();
            try
            {
                AppendDrivers(text, facts, drivers);
            }
            catch (Exception ex)
            {
                text.AppendLine("drivers\tERROR\t" + ex);
            }
        }
        catch (Exception ex)
        {
            text.AppendLine("ERROR: " + ex);
            File.WriteAllText(path, text.ToString());
            return 1;
        }

        File.WriteAllText(path, text.ToString());
        return 0;
    }

    /// <summary>What Windows says about the processor's set-up, and what the Cores page would make of it.</summary>
    private static void AppendFacts(StringBuilder text, Snapshot snapshot, Limits limits, ISystemFacts facts)
    {
        const string na = "not available";
        void Line(params string[] cells) => text.AppendLine(string.Join("\t", cells));
        void Report(Exception ex) => text.AppendLine($"facts\tERROR\t{ex.GetType().Name}: {ex.Message}");

        var topology = FactsGatherer.Topology(facts, Report);
        if (topology is null)
        {
            Line("facts", "topology", na);
        }
        else
        {
            // Runs of neighbouring cores that share the same amount of cache.
            var runs = new List<(long Bytes, int First, int Last)>();
            foreach (var core in topology.Cores.OrderBy(c => c.Number))
            {
                if (runs.Count > 0 && runs[^1].Bytes == core.L3Bytes) runs[^1] = (core.L3Bytes, runs[^1].First, core.Number);
                else runs.Add((core.L3Bytes, core.Number, core.Number));
            }
            var cache = string.Join("; ", runs.Select(r => $"{r.Bytes >> 20} MB L3: cores {r.First}-{r.Last}"));
            Line("facts", "topology", $"{topology.Cores.Count} cores; {cache}; apic ids for {topology.Cores.Sum(c => c.ApicIds.Count)} threads ({topology.Cores.SelectMany(c => c.ApicIds).Distinct().Count()} distinct)");
            Line("facts", "apic ids", string.Join(" ", topology.Cores.Select(c => $"{c.Number}:{string.Join("/", c.ApicIds)}")));
        }

        var parked = FactsGatherer.Parked(facts, Report);
        Line("facts", "parked", parked is null ? na : $"{parked.Count(p => p)} of {parked.Count} threads");

        var now = DateTimeOffset.Now;
        var slow = FactsGatherer.Slow(facts, now, Report);
        Line("facts", "optimiser running", slow.Setup.OptimiserRunning?.ToString() ?? na);
        Line("facts", "game bar installed", slow.Setup.GameBarInstalled?.ToString() ?? na);
        Line("facts", "game mode on", slow.Setup.GameModeOn?.ToString() ?? na);
        Line("facts", "power plan", slow.Setup.PowerPlan is { } plan ? $"{plan.Name} (balanced={plan.IsBalanced})" : na);
        Line("facts", "cores enabled", slow.Setup.CoreCount is { } count ? $"{count.Enabled} of {count.Total}" : na);
        Line("facts", $"hardware errors ({ProcessorErrors.Days} days)", slow.Errors?.Count.ToString(CultureInfo.InvariantCulture) ?? na);
        foreach (var e in slow.Errors ?? [])
            Line("facts", "hardware error", e.Time.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture), $"id={e.EventId}", $"apic={e.ApicId}");

        var cpuIds = snapshot.Hardware.Where(h => h.Kind == HardwareKind.Cpu).Select(h => h.Id).ToHashSet();
        var lines = snapshot.Readings
            .Where(r => cpuIds.Contains(r.HardwareId))
            .Select(r => new SensorLine(CoreReadings.ProcessorGroup, "", r.Kind, r.Name,
                r.Value is { } v && !double.IsNaN(v) ? v : null, null, null))
            .ToList();
        var frame = new CoresEngine(topology, limits.Cpu).Update(lines, parked, slow, now);

        Line("cores", "verdict", frame.Verdict.Level.ToString(), frame.Verdict.Text, frame.Verdict.Detail ?? "");
        Line("cores", "now", frame.NowText);
        foreach (var tick in frame.Ticks) Line("cores", "tick", tick.State.ToString(), tick.Text, tick.Advice ?? "");
        foreach (var half in frame.Halves)
        {
            var cells = half.Cores.Select(c => $"{c.Number}: {c.SpeedText} {c.LoadText}{(c.Resting ? " (resting)" : "")}");
            Line("cores", "half", half.Title, half.TemperatureText, string.Join(" | ", cells));
        }
        Line("cores", "errors", frame.ErrorsText);
    }

    /// <summary>What Windows says about devices and drivers, and what the Drivers page would make of it.</summary>
    private static void AppendDrivers(StringBuilder text, ISystemFacts system, IDriverFacts drivers)
    {
        const string na = "not available";
        void Line(params string[] cells) => text.AppendLine(string.Join("\t", cells));
        void Report(Exception ex) => text.AppendLine($"drivers\tERROR\t{ex.GetType().Name}: {ex.Message}");
        static string Count<T>(IReadOnlyList<T>? list) => list?.Count.ToString(CultureInfo.InvariantCulture) ?? na;

        var now = DateTimeOffset.Now;
        var facts = DriverFactsGatherer.Read(drivers, system, now, Report);
        Line("drivers", "facts", "devices", facts.Devices is { } devices
            ? $"{devices.Count} ({devices.Count(d => d.ProblemCode > 0)} with a problem code)"
            : na);
        Line("drivers", "facts", "driver services", Count(facts.DriverServices));
        Line("drivers", "facts", "log entries", Count(facts.Log));
        Line("drivers", "facts", "crash dumps", facts.CrashDumps is { } dumps
            ? $"{dumps.Count}: {string.Join(", ", dumps.Select(d => d.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)))}"
            : na);
        Line("drivers", "facts", "hardware errors", Count(facts.HardwareErrors));

        var frame = DriversEngine.Build(facts, now, Report);
        Line("drivers", "verdict", frame.Verdict.Level.ToString(), frame.Verdict.Text, frame.Verdict.Detail ?? "");
        foreach (var row in frame.Parts.Concat(frame.Windows))
            Line("drivers", "row", row.Title, row.Level.ToString(), row.Device ?? "", string.Join(" | ", row.Lines), string.Join(" | ", row.Quiet));
        foreach (var note in frame.Notes) Line("drivers", "note", note.Text, note.Message ?? "");
        foreach (var driver in frame.MainDrivers) Line("drivers", "driver", driver);
        Line("drivers", "checked", frame.CheckedText);
    }
}
