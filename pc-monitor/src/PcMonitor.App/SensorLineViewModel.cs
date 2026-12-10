using System.Collections.ObjectModel;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>One line of the all-sensors list.</summary>
internal sealed class SensorLineViewModel(string name) : Observable
{
    private string _value = "";
    private string _min = "";
    private string _max = "";
    private bool _isVisible = true;

    public string Name { get; } = name;

    public string Value { get => _value; private set => Set(ref _value, value); }
    public string Min { get => _min; private set => Set(ref _min, value); }
    public string Max { get => _max; private set => Set(ref _max, value); }
    public bool IsVisible { get => _isVisible; set => Set(ref _isVisible, value); }

    public void Apply(SensorLine line)
    {
        Value = DisplayText.FormatSensor(line.Kind, line.Value);
        Min = DisplayText.FormatSensor(line.Kind, line.Min);
        Max = DisplayText.FormatSensor(line.Kind, line.Max);
    }
}

/// <summary>One device in the all-sensors list ("Ryzen 9 9950X3D"), holding its lines.</summary>
internal sealed class SensorHardwareViewModel(string name) : Observable
{
    private bool _isExpanded = true;
    private bool _isVisible = true;

    public string Name { get; } = name;
    public ObservableCollection<SensorLineViewModel> Lines { get; } = [];
    public Dictionary<string, SensorLineViewModel> ByKey { get; } = [];

    public bool IsExpanded { get => _isExpanded; set => Set(ref _isExpanded, value); }
    public bool IsVisible { get => _isVisible; set => Set(ref _isVisible, value); }
}

/// <summary>One part heading in the all-sensors list ("Processor"), holding its devices.</summary>
internal sealed class SensorGroupViewModel(string name) : Observable
{
    private bool _isExpanded = true;
    private bool _isVisible = true;

    public string Name { get; } = name;
    public ObservableCollection<SensorHardwareViewModel> Hardware { get; } = [];

    public bool IsExpanded { get => _isExpanded; set => Set(ref _isExpanded, value); }
    public bool IsVisible { get => _isVisible; set => Set(ref _isVisible, value); }
}
