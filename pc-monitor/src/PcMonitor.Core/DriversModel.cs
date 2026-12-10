namespace PcMonitor.Core;

/// <summary>The five groups the Drivers page sorts every device into.</summary>
public enum Part { Graphics, Drives, Network, Sound, Other }

/// <summary>
/// One device Windows says is present. DeviceClass is Windows' own class name ("Display", "Net"),
/// Service is the name of the driver that runs it, and ProblemCode is 0 when Windows sees no fault.
/// </summary>
public sealed record DeviceFact(
    string Name, string DeviceClass, string? Service, int ProblemCode, string InstanceId,
    string? Provider = null, string? Version = null, DateOnly? DriverDate = null, bool? Signed = null)
{
    /// <summary>ProblemCode when Windows did not say whether the device is working.</summary>
    public const int UnknownProblem = -1;
}

/// <summary>
/// One entry of Windows' System log. Level uses Windows' numbers: 1 critical, 2 error, 3 warning,
/// 4 information. BugcheckCode is only filled for the "unexpected shutdown" entry.
/// </summary>
public sealed record LogEntry(
    DateTimeOffset Time, string Source, int EventId, int Level, string? Message = null, int? BugcheckCode = null);

/// <summary>Everything one check read. A list is null when it could not be read.</summary>
public sealed record DriverFacts(
    IReadOnlyList<DeviceFact>? Devices, IReadOnlyList<string>? DriverServices, IReadOnlyList<LogEntry>? Log,
    IReadOnlyList<DateTimeOffset>? CrashDumps, IReadOnlyList<HardwareErrorEvent>? HardwareErrors, DateTimeOffset CheckedAt);

/// <summary>
/// One row of the page. Level None is grey ("could not check"). Lines are in normal text and Quiet
/// in grey. Sentence is what the verdict says when this is the only coloured row.
/// </summary>
public sealed record DriverRow(
    string Title, Level Level, string? Device, IReadOnlyList<string> Lines, string? Advice,
    IReadOnlyList<string> Quiet, string? Sentence);

/// <summary>One line under "Show everything". Message is Windows' own text, when it has any.</summary>
public sealed record MinorNote(string Text, string? Message);

/// <summary>Everything the Drivers page shows after one check.</summary>
public sealed record DriversFrame(
    Verdict Verdict, IReadOnlyList<DriverRow> Parts, IReadOnlyList<DriverRow> Windows,
    IReadOnlyList<MinorNote> Notes, IReadOnlyList<string> MainDrivers, string CheckedText, DateTimeOffset? CheckedAt = null);
