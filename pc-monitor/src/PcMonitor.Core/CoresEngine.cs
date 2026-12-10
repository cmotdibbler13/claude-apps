namespace PcMonitor.Core;

/// <summary>
/// One core on the page. A resting core still carries its numbers; the page shows the word
/// "resting" in their place. PeakText is the highest it has reached since the app was opened.
/// </summary>
public sealed record CoreCell(int Number, bool Resting, string SpeedText, string LoadText, double? LoadPercent, string PeakText);

/// <summary>One half of the chip: its name, its chiplet's temperature, and its cores.</summary>
public sealed record HalfView(
    string Title,
    string TemperatureText,
    Level TemperatureLevel,
    string TopSpeedText,
    IReadOnlyList<CoreCell> Cores);

/// <summary>Everything the Cores page needs after one refresh.</summary>
public sealed record CoresFrame(
    Verdict Verdict,
    string NowText,
    IReadOnlyList<SetupTick> Ticks,
    IReadOnlyList<HalfView> Halves,
    string FullLoadText,
    bool FullLoadComplete,
    string ErrorsText,
    Level ErrorsLevel);

/// <summary>
/// Turns one refresh of sensors and Windows facts into the Cores page, and remembers what each
/// core has reached since the app was opened. Never judges a resting core, a slower half or an
/// uneven load: those are how this chip is meant to behave.
/// </summary>
public sealed class CoresEngine
{
    private readonly CoreMemory _memory = new();
    private readonly Limit _cpuLimit;
    private readonly Action<Exception>? _report;
    private CpuTopology? _topology;
    private Dictionary<int, CoreInfo> _known = [];

    /// <param name="topology">The chip's layout, or null if Windows could not give it (see <see cref="UseTopology"/>).</param>
    /// <param name="report">Told about anything that goes wrong inside <see cref="Update"/>, which itself never throws.</param>
    public CoresEngine(CpuTopology? topology, Limit cpuLimit, Action<Exception>? report = null)
    {
        _cpuLimit = cpuLimit;
        _report = report;
        SetTopology(topology);
    }

    /// <summary>
    /// Adopts a layout that was read after the engine was made (the first read failed). What each
    /// core has reached since the app was opened is kept. Call it from the same thread as Update.
    /// </summary>
    public void UseTopology(CpuTopology topology) => SetTopology(topology);

    private void SetTopology(CpuTopology? value)
    {
        _topology = value;
        _known = value?.Cores.GroupBy(c => c.Number).ToDictionary(g => g.Key, g => g.First()) ?? [];
    }

    /// <param name="sensors">The all-sensors list of the same refresh; empty when the sensors could not be read.</param>
    /// <param name="parked">Which threads Windows is resting, or null if it could not say.</param>
    /// <param name="slow">The latest set-up and error-log facts, or null before the first check has finished.</param>
    public CoresFrame Update(IReadOnlyList<SensorLine> sensors, IReadOnlyList<bool>? parked, SlowFacts? slow, DateTimeOffset now)
    {
        try
        {
            return Build(sensors, parked, slow, now);
        }
        catch (Exception ex)
        {
            // The Temperatures page is fed by the same refresh. A fault here becomes a grey page
            // and a line in the error log; it never stops the refresh.
            _report?.Invoke(ex);
            return new CoresFrame(
                new Verdict(Level.None, CoresVerdict.CouldNotCheck, null),
                NowLine.Unavailable,
                SetupChecks.Evaluate(null, null),
                [],
                CoresText.NotAvailable,
                false,
                CoresText.NotAvailable,
                Level.None);
        }
    }

    private CoresFrame Build(IReadOnlyList<SensorLine> sensors, IReadOnlyList<bool>? parked, SlowFacts? slow, DateTimeOffset now)
    {
        var readings = CoreReadings.From(sensors, _topology);
        var layout = CoreLayouts.From(_topology, readings.Cores.Count);
        _memory.Observe(readings.Cores);

        var byNumber = readings.Cores.ToDictionary(c => c.Number);
        var states = new List<CoreState>();
        var halves = new List<HalfView>();
        foreach (var half in layout.Halves)
        {
            var cells = new List<CoreCell>();
            foreach (var number in half.CoreNumbers)
            {
                byNumber.TryGetValue(number, out var reading);
                var resting = IsResting(number, parked);
                states.Add(new CoreState(number, half.Kind, reading?.LoadPercent, resting));
                cells.Add(new CoreCell(
                    number,
                    resting,
                    CoresText.Speed(reading?.SpeedMhz),
                    CoresText.Load(reading?.LoadPercent),
                    reading?.LoadPercent,
                    CoresText.CorePeak(_memory.PeakSpeedMhz(number), _memory.PeakLoad(number))));
            }

            var temperature = half.CcdNumber == 1 ? readings.Ccd1 : readings.Ccd2;
            halves.Add(new HalfView(
                half.Title,
                CoresText.Temperature(temperature),
                _cpuLimit.Classify(temperature),
                CoresText.TopSpeed(_memory.TopSpeedMhz(half.CoreNumbers)),
                cells));
        }

        var ticks = SetupChecks.Evaluate(slow?.Setup, layout.HasCacheHalf);
        var errors = ProcessorErrors.Summarise(slow?.Errors, now, _topology);
        var atFullLoad = states.Count(s => _memory.HasRunAtFullLoad(s.Number));

        return new CoresFrame(
            CoresVerdict.Decide(ticks, errors, firstCheckDone: slow is not null),
            // "Nothing resting" is only said when Windows answered for every thread.
            NowLine.Describe(states, parkingKnown: parked is not null && (states.Any(s => s.Resting) || CoversEveryThread(states, parked))),
            ticks,
            halves,
            CoresText.FullLoad(atFullLoad, states.Count),
            states.Count > 0 && atFullLoad == states.Count,
            errors.Text,
            errors.Level);
    }

    private bool CoversEveryThread(IReadOnlyList<CoreState> states, IReadOnlyList<bool> parked) =>
        states.SelectMany(s => Threads(s.Number)).All(t => t >= 0 && t < parked.Count);

    private IReadOnlyList<int> Threads(int core) => _known.TryGetValue(core, out var info) ? info.Threads : [2 * core - 2, 2 * core - 1];

    /// <summary>A core is resting only when Windows says every one of its threads is. Anything unknown counts as awake.</summary>
    private bool IsResting(int core, IReadOnlyList<bool>? parked)
    {
        if (parked is null) return false;
        var threads = Threads(core);
        return threads.Count > 0 && threads.All(t => t >= 0 && t < parked.Count && parked[t]);
    }
}
