using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using PcMonitor.Core;

namespace PcMonitor.App;

internal abstract class Observable : INotifyPropertyChanged
{
    public event PropertyChangedEventHandler? PropertyChanged;

    protected bool Set<T>(ref T field, T value, [CallerMemberName] string? name = null)
    {
        if (EqualityComparer<T>.Default.Equals(field, value)) return false;
        field = value;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
        return true;
    }

    protected void Raise([CallerMemberName] string? name = null) =>
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
}

/// <summary>One number on the main screen.</summary>
internal sealed class GaugeViewModel(string key) : Observable
{
    private string _label = "";
    private string _valueText = "";
    private string _text = "";
    private string _peakText = "";
    private Level _level;
    private bool _isAvailable;

    public string Key { get; } = key;

    public string Label { get => _label; private set => Set(ref _label, value); }

    /// <summary>The value on its own: "63 °C".</summary>
    public string ValueText { get => _valueText; private set => Set(ref _valueText, value); }

    /// <summary>Label and value together: "load 14%".</summary>
    public string Text { get => _text; private set => Set(ref _text, value); }

    /// <summary>"max 71 °C", or empty.</summary>
    public string PeakText { get => _peakText; private set => Set(ref _peakText, value); }

    public Level Level { get => _level; private set => Set(ref _level, value); }

    public bool IsAvailable { get => _isAvailable; private set => Set(ref _isAvailable, value); }

    public void Apply(Gauge gauge)
    {
        Label = gauge.Label;
        ValueText = GaugeFormatter.Format(gauge with { Label = "" });
        Text = GaugeFormatter.Format(gauge);
        PeakText = GaugeFormatter.FormatPeak(gauge);
        Level = gauge.Level;
        IsAvailable = gauge.Value is not null;
    }
}

/// <summary>One row (card) of the main screen.</summary>
internal sealed class RowViewModel(PartId part) : Observable
{
    private string _title = "";
    private string _model = "";

    public PartId Part { get; } = part;

    public bool IsDrives => Part == PartId.Drives;

    public string Title { get => _title; private set => Set(ref _title, value); }

    public string Model { get => _model; private set => Set(ref _model, value); }

    public ObservableCollection<GaugeViewModel> Main { get; } = [];

    public ObservableCollection<GaugeViewModel> Supporting { get; } = [];

    public void Apply(PartRow row)
    {
        Title = row.Title;
        Model = DisplayText.TidyModel(row.Model);
        Sync(Main, row.Main);
        Sync(Supporting, row.Supporting);
    }

    /// <summary>Updates the gauges in place so the screen does not flicker; rebuilds only if the set changed.</summary>
    private static void Sync(ObservableCollection<GaugeViewModel> target, IReadOnlyList<Gauge> source)
    {
        var sameShape = target.Count == source.Count
            && target.Zip(source).All(pair => pair.First.Key == pair.Second.Key);
        if (!sameShape)
        {
            target.Clear();
            foreach (var gauge in source) target.Add(new GaugeViewModel(gauge.Key));
        }
        for (var i = 0; i < source.Count; i++) target[i].Apply(source[i]);
    }
}
