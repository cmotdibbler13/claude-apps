namespace PcMonitor.Core;

/// <summary>Builds the five "Parts" rows of the Drivers page: Graphics, Drives, Network, Sound, Other.</summary>
public static class PartRows
{
    /// <summary>Windows' problem code for a device the user has switched off themselves: not a fault.</summary>
    public const int SwitchedOffCode = 22;

    /// <summary>Set after "Safely remove" while the device is still plugged in: not a fault.</summary>
    public const int EjectedCode = 47;

    /// <summary>Windows is in the middle of removing the device; it is gone a moment later. Not a fault.</summary>
    public const int BeingRemovedCode = 21;

    private static bool IsFault(DeviceFact d) =>
        d.ProblemCode is not (0 or DeviceFact.UnknownProblem or SwitchedOffCode or EjectedCode or BeingRemovedCode);

    private static readonly Part[] Parts = Enum.GetValues<Part>();

    /// <summary>Always five rows, in page order.</summary>
    public static IReadOnlyList<DriverRow> Build(DriverFacts facts, DateTimeOffset now)
    {
        if (facts.Devices is not { } devices)
        {
            // Without the device list nothing can be tied to a part, except the one entry that names
            // its own part ("the display driver stopped responding"): that still shows.
            var known = facts.Log is { } entries ? DriverTrouble.Sort(entries, PartMap.From([]), now) : [];
            return Parts
                .Select(p => known.Any(t => t.Part == p && t.RecentCount > 0)
                    ? Row(p, [], known, now)
                    : new DriverRow(DriversText.PartTitle(p), Level.None, null, [DriversText.NotAvailable], null, [], null))
                .ToList();
        }

        var map = PartMap.From(devices);
        var trouble = facts.Log is { } log ? DriverTrouble.Sort(log, map, now) : null;
        return Parts.Select(p => Row(p, devices, trouble, now)).ToList();
    }

    /// <summary>trouble is null when the log could not be read.</summary>
    private static DriverRow Row(Part part, IReadOnlyList<DeviceFact> allDevices, IReadOnlyList<Trouble>? trouble, DateTimeOffset now)
    {
        var devices = allDevices.Where(d => PartMap.PartOfClass(d.DeviceClass) == part).ToList();
        var named = NamedDevice(part, devices);
        var mine = (trouble ?? []).Where(t => t.Part == part).ToList();
        var recent = mine.Where(t => t.RecentCount > 0).ToList();

        var faults = devices.Where(IsFault).ToList();
        var unsigned = part is Part.Graphics or Part.Network or Part.Sound
            ? devices.Where(d => PartMap.IsMakerDriver(d) && d.Signed == false).ToList()
            : [];

        var lines = new List<string>();
        lines.AddRange(faults.Select(d => DriversText.FaultLine(d.Name, d.ProblemCode)));
        lines.AddRange(recent.Select(DriversText.Recent));
        lines.AddRange(unsigned.Select(d => DriversText.UnsignedSentence(d.Name) + "."));

        var quiet = new List<string>();
        quiet.AddRange(mine.Where(t => t.EarlierCount > 0).Select(DriversText.Earlier));
        quiet.AddRange(devices.Where(d => d.ProblemCode == SwitchedOffCode).Select(d => DriversText.SwitchedOff(d.Name)));
        quiet.AddRange(devices.Where(d => d.ProblemCode == EjectedCode).Select(d => DriversText.Ejected(d.Name)));

        string? sentence = null;
        if (faults.Count > 0) sentence = DriversText.FaultSentence(faults[0].Name);
        else if (recent.Count > 0)
            sentence = DriversText.TroubleSentence(part, recent.Sum(t => t.RecentCount), recent.Max(t => t.RecentLatest!.Value), now);
        else if (unsigned.Count > 0) sentence = DriversText.UnsignedSentence(unsigned[0].Name);

        var advice = recent.Count > 0 ? DriversText.Advice(recent[0].Kind, part, DriversText.Maker(named?.Provider)) : null;

        Level level;
        if (lines.Count > 0)
        {
            level = Level.Amber;
        }
        else if (trouble is null)
        {
            level = Level.None;   // nothing found, but the log was not read: could not check
            lines.Add(DriversText.NotAvailable);
        }
        else
        {
            level = Level.Green;
            lines.Add(DriversText.NoErrors(part, allKnown: devices.All(d => d.ProblemCode != DeviceFact.UnknownProblem)));
        }

        return new DriverRow(DriversText.PartTitle(part), level, DeviceLine(named), lines, advice, quiet, sentence);
    }

    /// <summary>
    /// The one device a row names: a real (not virtual) device whose driver comes from its maker.
    /// With several the row names none, except Graphics, which names the card the Temperatures page shows.
    /// </summary>
    private static DeviceFact? NamedDevice(Part part, IReadOnlyList<DeviceFact> devices)
    {
        var candidates = devices
            .Where(d => PartMap.IsMakerDriver(d) && !PartMap.IsVirtual(d))
            .OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (candidates.Count == 1) return candidates[0];
        if (part != Part.Graphics || candidates.Count == 0) return null;
        return candidates.FirstOrDefault(d => DriversText.Maker(d.Provider) == "NVIDIA") ?? candidates[0];
    }

    private static string? DeviceLine(DeviceFact? device)
    {
        if (device is null) return null;
        var name = DisplayText.TidyModel(DriversText.DeviceName(device.Name));
        return device.DriverDate is { } date ? $"{name} · driver dated {DriversText.LongDay(date)}" : name;
    }
}
