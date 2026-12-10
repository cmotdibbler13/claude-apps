using System.Collections.ObjectModel;
using System.Windows.Threading;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>Polls the engine on a background loop and exposes each frame to the window.</summary>
internal sealed class MainViewModel : Observable
{
    private readonly MonitorEngine _engine;
    private readonly CoresFeed _coresFeed;
    private readonly DriversFeed _driversFeed;
    private readonly TimeSpan _refresh;
    private readonly Dispatcher _dispatcher;

    private CancellationTokenSource? _stop;
    private Task? _loop;
    private Frame? _lastFrame;
    private string _signature = "";

    private string _statusText = "Starting…";
    private Level _overall = Level.None;
    private bool _showAll;
    private string _search = "";
    private PageTab _selectedPage;

    public MainViewModel(MonitorEngine engine, CoresFeed coresFeed, DriversFeed driversFeed, Settings settings, bool isLimited, Dispatcher dispatcher)
    {
        _engine = engine;
        _coresFeed = coresFeed;
        _driversFeed = driversFeed;
        _selectedPage = TemperaturesTab;
        Pages = [TemperaturesTab, CoresTab, DriversTab];
        _refresh = TimeSpan.FromSeconds(settings.RefreshSeconds);
        _dispatcher = dispatcher;
        IsLimited = isLimited;
    }

    /// <summary>Raised on the UI thread after each frame has been applied.</summary>
    public event Action<Frame>? FrameApplied;

    /// <summary>Raised on the UI thread when a refresh could not be shown.</summary>
    public event Action? RefreshFailed;

    public const string ProblemText = "Display problem — see error.log";

    public PageTab TemperaturesTab { get; } = new("Temperatures");

    public PageTab CoresTab { get; } = new("Cores");

    public PageTab DriversTab { get; } = new("Drivers");

    public ObservableCollection<PageTab> Pages { get; }

    public PageTab SelectedPage
    {
        get => _selectedPage;
        set
        {
            if (!Set(ref _selectedPage, value ?? TemperaturesTab)) return;
            Raise(nameof(IsTemperaturesPage));
            Raise(nameof(IsCoresPage));
            Raise(nameof(IsDriversPage));
            Raise(nameof(IsAllSensorsOpen));
        }
    }

    public bool IsTemperaturesPage => _selectedPage == TemperaturesTab;

    public bool IsCoresPage => _selectedPage == CoresTab;

    public bool IsDriversPage => _selectedPage == DriversTab;

    /// <summary>The Cores page. Kept up to date whichever page is showing.</summary>
    public CoresViewModel Cores { get; } = new();

    /// <summary>The Drivers page. It changes only when a new check has finished.</summary>
    public DriversViewModel Drivers { get; } = new();

    public ObservableCollection<RowViewModel> Rows { get; } = [];

    public ObservableCollection<SensorGroupViewModel> SensorGroups { get; } = [];

    public bool IsLimited { get; }

    public string StatusText { get => _statusText; private set => Set(ref _statusText, value); }

    public Level Overall { get => _overall; private set => Set(ref _overall, value); }

    /// <summary>Whether the all-sensors list is open. Never saved: it is closed on every launch.</summary>
    public bool ShowAll
    {
        get => _showAll;
        set
        {
            if (!Set(ref _showAll, value)) return;
            Raise(nameof(ShowAllText));
            Raise(nameof(IsAllSensorsOpen));
            if (value && _lastFrame is not null) ApplySensors(_lastFrame.AllSensors);
        }
    }

    public string ShowAllText => ShowAll ? "Hide all sensors" : "Show all sensors";

    /// <summary>The all-sensors list belongs to the Temperatures page: it is only on screen there.</summary>
    public bool IsAllSensorsOpen => ShowAll && IsTemperaturesPage;

    public string Search
    {
        get => _search;
        set
        {
            if (Set(ref _search, value ?? "")) ApplyFilter();
        }
    }

    public void Start()
    {
        if (_loop is not null) return;
        _stop = new CancellationTokenSource();
        var token = _stop.Token;
        _loop = Task.Run(() => RunAsync(token), token);
    }

    public void Stop()
    {
        if (_stop is null) return;
        _stop.Cancel();
        try
        {
            _loop?.Wait(TimeSpan.FromSeconds(3));
        }
        catch (AggregateException)
        {
            // Cancelled, as intended.
        }
        _stop.Dispose();
        _stop = null;
        _loop = null;
    }

    /// <summary>One read at a time: a slow read delays the next tick instead of overlapping it.</summary>
    private Task RunAsync(CancellationToken token) =>
        PollLoop.RunAsync(
            async () =>
            {
                var now = DateTimeOffset.Now;
                var frame = _engine.Tick(now);
                var cores = _coresFeed.Tick(frame, now);
                await _dispatcher.InvokeAsync(() => Apply(frame, cores), DispatcherPriority.Background, token);
            },
            OnRefreshFailed, _refresh, token);

    /// <summary>A refresh went wrong somewhere other than reading the sensors. Say so; the loop carries on.</summary>
    private void OnRefreshFailed(Exception ex)
    {
        ErrorLog.WriteOccasionally(ex);
        _dispatcher.BeginInvoke(() =>
        {
            StatusText = ProblemText;
            Overall = Level.None;
            RefreshFailed?.Invoke();
        });
    }

    private void Apply(Frame frame, CoresFrame cores)
    {
        Cores.Apply(cores);
        // A problem on the Cores page shows as a dot on its tab; it never touches the tray or the status line.
        CoresTab.Dot = cores.Verdict.Level is Level.Amber or Level.Red ? cores.Verdict.Level : Level.None;

        // The same goes for the Drivers page: a dot on its tab and nothing more.
        // Guarded on its own, so a surprise here can never reach the temperatures below it or the tray.
        try
        {
            var drivers = _driversFeed.Current;
            Drivers.Apply(drivers, DateTimeOffset.Now);
            DriversTab.Dot = drivers.Verdict.Level is Level.Amber or Level.Red ? drivers.Verdict.Level : Level.None;
        }
        catch (Exception ex)
        {
            ErrorLog.WriteOccasionally(ex);
        }

        _lastFrame = frame;
        StatusText = frame.StatusText;
        Overall = frame.Overall;

        var sameRows = Rows.Count == frame.Rows.Count && Rows.Zip(frame.Rows).All(p => p.First.Part == p.Second.Part);
        if (!sameRows)
        {
            Rows.Clear();
            foreach (var row in frame.Rows) Rows.Add(new RowViewModel(row.Part));
        }
        for (var i = 0; i < frame.Rows.Count; i++) Rows[i].Apply(frame.Rows[i]);

        // The list is only kept up to date while it is open.
        if (ShowAll) ApplySensors(frame.AllSensors);

        FrameApplied?.Invoke(frame);
    }

    private static string LineKey(SensorLine line) => $"{line.Kind}|{line.Name}";

    /// <summary>
    /// Updates the list in place. It is rebuilt only when the set of sensors changes, because
    /// rebuilding every refresh would reset scrolling and any sections the user has collapsed.
    /// </summary>
    private void ApplySensors(IReadOnlyList<SensorLine> lines)
    {
        var signature = string.Join("\n", lines.Select(l => $"{l.Group}|{l.Hardware}|{LineKey(l)}"));
        if (signature != _signature)
        {
            _signature = signature;
            Rebuild(lines);
        }

        foreach (var group in lines.GroupBy(l => (l.Group, l.Hardware)))
        {
            var hardware = SensorGroups.First(g => g.Name == group.Key.Group).Hardware.First(h => h.Name == group.Key.Hardware);
            foreach (var line in group)
            {
                if (hardware.ByKey.TryGetValue(LineKey(line), out var vm)) vm.Apply(line);
            }
        }
    }

    private void Rebuild(IReadOnlyList<SensorLine> lines)
    {
        // Remember what was collapsed so a changed sensor set does not reopen everything.
        var collapsedGroups = SensorGroups.Where(g => !g.IsExpanded).Select(g => g.Name).ToHashSet();
        var collapsedHardware = SensorGroups
            .SelectMany(g => g.Hardware.Where(h => !h.IsExpanded).Select(h => (g.Name, Hardware: h.Name)))
            .ToHashSet();

        SensorGroups.Clear();
        foreach (var byGroup in lines.GroupBy(l => l.Group))
        {
            var group = new SensorGroupViewModel(byGroup.Key) { IsExpanded = !collapsedGroups.Contains(byGroup.Key) };
            foreach (var byHardware in byGroup.GroupBy(l => l.Hardware))
            {
                var hardware = new SensorHardwareViewModel(byHardware.Key)
                {
                    IsExpanded = !collapsedHardware.Contains((byGroup.Key, byHardware.Key)),
                };
                foreach (var line in byHardware)
                {
                    // Two sensors with the same kind and name on one device share a line.
                    if (hardware.ByKey.ContainsKey(LineKey(line))) continue;
                    var vm = new SensorLineViewModel(line.Name);
                    hardware.ByKey[LineKey(line)] = vm;
                    hardware.Lines.Add(vm);
                }
                group.Hardware.Add(hardware);
            }
            SensorGroups.Add(group);
        }
        ApplyFilter();
    }

    private void ApplyFilter()
    {
        var term = _search.Trim();
        foreach (var group in SensorGroups)
        {
            foreach (var hardware in group.Hardware)
            {
                var hardwareMatches = term.Length == 0 || hardware.Name.Contains(term, StringComparison.OrdinalIgnoreCase);
                foreach (var line in hardware.Lines)
                    line.IsVisible = hardwareMatches || line.Name.Contains(term, StringComparison.OrdinalIgnoreCase);
                hardware.IsVisible = hardware.Lines.Any(l => l.IsVisible);
            }
            group.IsVisible = group.Hardware.Any(h => h.IsVisible);
        }
    }
}
