using System.Collections.ObjectModel;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>One page of the window, as its tab shows it. Dot None means no dot.</summary>
internal sealed class PageTab(string name) : Observable
{
    private Level _dot;

    public string Name { get; } = name;

    public Level Dot { get => _dot; set => Set(ref _dot, value); }

    public override string ToString() => Name;   // what screen readers and UI automation see
}

/// <summary>One yes/no line of the set-up panel.</summary>
internal sealed class TickViewModel : Observable
{
    private string _glyph = "";
    private string _text = "";
    private string? _advice;
    private Level _level;

    public string Glyph { get => _glyph; private set => Set(ref _glyph, value); }

    public string Text { get => _text; private set => Set(ref _text, value); }

    /// <summary>What to do about a failed check; shown as its tooltip.</summary>
    public string? Advice { get => _advice; private set => Set(ref _advice, value); }

    public Level Level { get => _level; private set => Set(ref _level, value); }

    public void Apply(SetupTick tick)
    {
        (Glyph, Level) = tick.State switch
        {
            TickState.Pass => ("✓", Level.Green),
            TickState.Fail => ("✕", Level.Amber),
            _ => ("–", Level.None),
        };
        Text = tick.Text;
        Advice = tick.Advice;
    }
}

internal sealed class CoreCellViewModel(int number) : Observable
{
    private string? _note;
    private bool _hasSpeed;
    private bool _hasLoad;
    private string _speedText = "";
    private string _loadText = "";
    private double _loadValue;
    private string? _peakText;

    public int Number { get; } = number;

    /// <summary>Shown in place of the numbers: "resting", or "not available" when neither number could be read.</summary>
    public string? Note
    {
        get => _note;
        private set
        {
            if (Set(ref _note, value)) Raise(nameof(HasNote));
        }
    }

    public bool HasNote => _note is not null;

    public bool HasSpeed { get => _hasSpeed; private set => Set(ref _hasSpeed, value); }

    public bool HasLoad { get => _hasLoad; private set => Set(ref _hasLoad, value); }

    public string SpeedText { get => _speedText; private set => Set(ref _speedText, value); }

    public string LoadText { get => _loadText; private set => Set(ref _loadText, value); }

    /// <summary>0-100, for the bar; 0 when the load is not known.</summary>
    public double LoadValue { get => _loadValue; private set => Set(ref _loadValue, value); }

    /// <summary>Tooltip; null (no tooltip) until there is something to say.</summary>
    public string? PeakText { get => _peakText; private set => Set(ref _peakText, value); }

    public void Apply(CoreCell cell)
    {
        HasSpeed = cell.SpeedText != CoresText.NotAvailable;
        HasLoad = cell.LoadPercent is not null;
        Note = cell.Resting ? "resting" : !HasSpeed && !HasLoad ? CoresText.NotAvailable : null;
        SpeedText = cell.SpeedText;
        LoadText = cell.LoadText;
        LoadValue = Math.Clamp(cell.LoadPercent ?? 0, 0, 100);
        PeakText = cell.PeakText.Length == 0 ? null : $"Core {cell.Number}: {cell.PeakText} since opened";
    }
}

internal sealed class HalfViewModel : Observable
{
    private string _title = "";
    private string _temperatureText = "";
    private Level _temperatureLevel;
    private string _topSpeedText = "";

    public string Title { get => _title; private set => Set(ref _title, value); }

    public string TemperatureText { get => _temperatureText; private set => Set(ref _temperatureText, value); }

    public Level TemperatureLevel { get => _temperatureLevel; private set => Set(ref _temperatureLevel, value); }

    public string TopSpeedText { get => _topSpeedText; private set => Set(ref _topSpeedText, value); }

    public ObservableCollection<CoreCellViewModel> Cores { get; } = [];

    public void Apply(HalfView half)
    {
        Title = half.Title;
        TemperatureText = half.TemperatureText;
        TemperatureLevel = half.TemperatureLevel;
        TopSpeedText = half.TopSpeedText;

        var same = Cores.Count == half.Cores.Count && Cores.Zip(half.Cores).All(p => p.First.Number == p.Second.Number);
        if (!same)
        {
            Cores.Clear();
            foreach (var cell in half.Cores) Cores.Add(new CoreCellViewModel(cell.Number));
        }
        for (var i = 0; i < half.Cores.Count; i++) Cores[i].Apply(half.Cores[i]);
    }
}

/// <summary>The Cores page. Updated in place on every refresh so nothing flickers.</summary>
internal sealed class CoresViewModel : Observable
{
    private string _verdictText = CoresVerdict.Checking;
    private string? _verdictDetail;
    private Level _verdictLevel;
    private string _nowText = "";
    private string _fullLoadText = "";
    private bool _fullLoadComplete;
    private string _errorsText = "";
    private Level _errorsLevel;

    public string VerdictText { get => _verdictText; private set => Set(ref _verdictText, value); }

    /// <summary>One sentence of advice under the verdict, or null.</summary>
    public string? VerdictDetail
    {
        get => _verdictDetail;
        private set
        {
            if (Set(ref _verdictDetail, value)) Raise(nameof(HasVerdictDetail));
        }
    }

    public bool HasVerdictDetail => !string.IsNullOrEmpty(_verdictDetail);

    public Level VerdictLevel { get => _verdictLevel; private set => Set(ref _verdictLevel, value); }

    public string NowText { get => _nowText; private set => Set(ref _nowText, value); }

    public ObservableCollection<TickViewModel> Ticks { get; } = [];

    public ObservableCollection<HalfViewModel> Halves { get; } = [];

    public string FullLoadText { get => _fullLoadText; private set => Set(ref _fullLoadText, value); }

    public bool FullLoadComplete { get => _fullLoadComplete; private set => Set(ref _fullLoadComplete, value); }

    public string ErrorsText { get => _errorsText; private set => Set(ref _errorsText, value); }

    /// <summary>Amber or red when errors are logged; None otherwise, so "none" reads as ordinary text.</summary>
    public Level ErrorsLevel { get => _errorsLevel; private set => Set(ref _errorsLevel, value); }

    public void Apply(CoresFrame frame)
    {
        VerdictText = frame.Verdict.Text;
        VerdictDetail = frame.Verdict.Detail;
        VerdictLevel = frame.Verdict.Level;
        NowText = "Now: " + frame.NowText;
        FullLoadText = frame.FullLoadText;
        FullLoadComplete = frame.FullLoadComplete;
        ErrorsText = frame.ErrorsText;
        ErrorsLevel = frame.ErrorsLevel == Level.Green ? Level.None : frame.ErrorsLevel;

        if (Ticks.Count != frame.Ticks.Count)
        {
            Ticks.Clear();
            foreach (var _ in frame.Ticks) Ticks.Add(new TickViewModel());
        }
        for (var i = 0; i < frame.Ticks.Count; i++) Ticks[i].Apply(frame.Ticks[i]);

        if (Halves.Count != frame.Halves.Count)
        {
            Halves.Clear();
            foreach (var _ in frame.Halves) Halves.Add(new HalfViewModel());
        }
        for (var i = 0; i < frame.Halves.Count; i++) Halves[i].Apply(frame.Halves[i]);
    }
}
