namespace PcMonitor.Core;

/// <summary>
/// One processor core as Windows describes it. Number counts from 1; Threads are Windows'
/// logical processor numbers (from 0); ApicIds are the hardware's own names for those threads,
/// which is how Windows names a core in an error report.
/// </summary>
public sealed record CoreInfo(int Number, IReadOnlyList<int> Threads, long L3Bytes, IReadOnlyList<int> ApicIds);

public sealed record CpuTopology(IReadOnlyList<CoreInfo> Cores);

/// <summary>One core's sensors on one refresh. Null means that reading is not available.</summary>
public sealed record CoreReading(int Number, double? SpeedMhz, double? LoadPercent);

public sealed record CpuReadings(IReadOnlyList<CoreReading> Cores, double? Ccd1, double? Ccd2);

/// <summary>Plain is used when the chip's two halves cannot be told apart by their cache.</summary>
public enum HalfKind { Cache, Speed, Plain }

/// <summary>One half of the chip: which cores, what to call it, and which chiplet temperature is its own.</summary>
public sealed record HalfLayout(HalfKind Kind, string Title, int CcdNumber, IReadOnlyList<int> CoreNumbers);

public sealed record CoreLayout(IReadOnlyList<HalfLayout> Halves, bool? HasCacheHalf);
