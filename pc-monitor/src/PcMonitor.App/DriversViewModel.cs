using System.Collections.ObjectModel;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>One row of the Drivers page: a part of the PC, or one of the things Windows keeps a record of.</summary>
internal sealed class DriverRowViewModel : Observable
{
    private string _title = "";
    private string _glyph = "";
    private Level _level;
    private string? _device;
    private string? _advice;
    private IReadOnlyList<string> _lines = [];
    private IReadOnlyList<string> _quiet = [];

    public string Title { get => _title; private set => Set(ref _title, value); }

    /// <summary>A tick when all is well, a dot when there is something to look at, a dash when it could not be checked.</summary>
    public string Glyph { get => _glyph; private set => Set(ref _glyph, value); }

    public Level Level
    {
        get => _level;
        private set
        {
            if (Set(ref _level, value)) Raise(nameof(IsGrey));
        }
    }

    public bool IsGrey => _level == Level.None;

    public string? Device
    {
        get => _device;
        private set
        {
            if (Set(ref _device, value)) Raise(nameof(HasDevice));
        }
    }

    public bool HasDevice => !string.IsNullOrEmpty(_device);

    public IReadOnlyList<string> Lines { get => _lines; private set => Set(ref _lines, value); }

    public string? Advice
    {
        get => _advice;
        private set
        {
            if (Set(ref _advice, value)) Raise(nameof(HasAdvice));
        }
    }

    public bool HasAdvice => !string.IsNullOrEmpty(_advice);

    public IReadOnlyList<string> Quiet { get => _quiet; private set => Set(ref _quiet, value); }

    public void Apply(DriverRow row)
    {
        Title = row.Title;
        Level = row.Level;
        Glyph = row.Level switch
        {
            Level.Green => "✓",
            Level.Amber or Level.Red => "●",
            _ => "–",
        };
        Device = row.Device;
        Lines = row.Lines;
        Advice = row.Advice;
        Quiet = row.Quiet;
    }
}

/// <summary>The Drivers page. It only changes when a new check has finished, about every five minutes.</summary>
internal sealed class DriversViewModel : Observable
{
    private DriversFrame? _applied;
    private string _verdictText = DriversVerdict.Checking;
    private string? _verdictDetail;
    private Level _verdictLevel;
    private bool _showEverything;
    private IReadOnlyList<MinorNote> _notes = [];
    private IReadOnlyList<string> _mainDrivers = [];
    private string _checkedText = "";

    public string VerdictText { get => _verdictText; private set => Set(ref _verdictText, value); }

    /// <summary>One sentence under the verdict, or null.</summary>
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

    public ObservableCollection<DriverRowViewModel> Parts { get; } = [];

    public ObservableCollection<DriverRowViewModel> Windows { get; } = [];

    /// <summary>Whether the minor notes and the driver list are open. Never saved: closed on every launch.</summary>
    public bool ShowEverything
    {
        get => _showEverything;
        set
        {
            if (Set(ref _showEverything, value)) Raise(nameof(ShowEverythingText));
        }
    }

    public string ShowEverythingText => ShowEverything ? "Hide everything" : "Show everything";

    public IReadOnlyList<MinorNote> Notes
    {
        get => _notes;
        private set
        {
            if (Set(ref _notes, value)) Raise(nameof(HasNoNotes));
        }
    }

    public bool HasNoNotes => _notes.Count == 0;

    public IReadOnlyList<string> MainDrivers
    {
        get => _mainDrivers;
        private set
        {
            if (Set(ref _mainDrivers, value)) Raise(nameof(HasNoMainDrivers));
        }
    }

    public bool HasNoMainDrivers => _mainDrivers.Count == 0;

    public string CheckedText { get => _checkedText; private set => Set(ref _checkedText, value); }

    /// <summary>Raised after a new check has been put on the page.</summary>
    public event Action? Applied;

    public void Apply(DriversFrame frame, DateTimeOffset now)
    {
        // The time of the check gains its date once midnight passes, so it is refreshed every time.
        CheckedText = frame.CheckedAt is { } at ? DriversText.Checked(at, now) : frame.CheckedText;
        if (ReferenceEquals(frame, _applied)) return;   // the same check as last time: nothing else to redraw

        VerdictText = frame.Verdict.Text;
        VerdictDetail = frame.Verdict.Detail;
        VerdictLevel = frame.Verdict.Level;
        ApplyRows(Parts, frame.Parts);
        ApplyRows(Windows, frame.Windows);
        Notes = frame.Notes;
        MainDrivers = frame.MainDrivers;
        _applied = frame;   // last, so a page that failed half-way is drawn again next time
        Applied?.Invoke();
    }

    private static void ApplyRows(ObservableCollection<DriverRowViewModel> rows, IReadOnlyList<DriverRow> frame)
    {
        if (rows.Count != frame.Count)
        {
            rows.Clear();
            foreach (var _ in frame) rows.Add(new DriverRowViewModel());
        }
        for (var i = 0; i < frame.Count; i++) rows[i].Apply(frame[i]);
    }
}
