namespace PcMonitor.Core;

public enum PartId { Processor, Graphics, Motherboard, Drives }

/// <summary>One number on the main screen. Level None means missing, or simply not judged.</summary>
public sealed record Gauge(string Key, string Label, double? Value, string Unit, Level Level, double? Peak = null);

/// <summary>One row of the main screen. Level is the worst level among its gauges.</summary>
public sealed record PartRow(
    PartId Part,
    string Title,
    string Model,
    IReadOnlyList<Gauge> Main,
    IReadOnlyList<Gauge> Supporting,
    Level Level);
