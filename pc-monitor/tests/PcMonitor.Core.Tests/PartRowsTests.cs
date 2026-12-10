using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class PartRowsTests
{
    private static readonly DateTimeOffset Now = DriverSnap.Now;

    private static IReadOnlyList<DriverRow> Build(
        IReadOnlyList<LogEntry>? log = null, IReadOnlyList<DeviceFact>? devices = null, Missing missing = Missing.Nothing) =>
        PartRows.Build(DriverSnap.Facts(devices: devices, log: log, missing: missing), Now);

    [Fact]
    public void Build_Graphics_MatchesTheSpecSketch()
    {
        var row = Build(DriverLogs.Graphics()).Row("Graphics");

        Assert.Equal(Level.Amber, row.Level);
        Assert.Equal("RTX 4060 Ti · driver dated 21 Nov 2026", row.Device);
        Assert.Equal(["Driver errors: 4, latest 4 Dec 23:11"], row.Lines);
        Assert.Equal(["Earlier: 5 driver errors between 20 and 28 Nov"], row.Quiet);
        Assert.Equal(
            "Usually a hiccup in a 3D program. If programs keep closing, reinstalling the newest NVIDIA driver is the first thing to try.",
            row.Advice);
        Assert.Equal("The graphics driver logged errors 2 days ago", row.Sentence);
    }

    [Fact]
    public void Build_Drives_MatchesTheSpecSketch()
    {
        var row = Build(DriverLogs.Drives()).Row("Drives");

        Assert.Equal(Level.Amber, row.Level);
        Assert.Null(row.Device);
        Assert.Equal(["Bad-block errors: 2, latest 5 Dec 22:19"], row.Lines);
        Assert.Equal(["Earlier: 1,176 bad-block errors on 17 Nov"], row.Quiet);
        Assert.Equal("Often a USB stick or card on its way out. If nothing was plugged in, back up and check the drives.", row.Advice);
        Assert.Equal("A drive logged errors yesterday", row.Sentence);
        Assert.DoesNotContain(row.Lines.Concat(row.Quiet), l => l.Contains("Harddisk") || l.Contains("CdRom"));
    }

    [Fact]
    public void Build_NothingLogged_FiveGreenRows()
    {
        var rows = Build();

        Assert.Equal(["Graphics", "Drives", "Network", "Sound", "Other"], rows.Select(r => r.Title));
        Assert.All(rows, r => Assert.Equal(Level.Green, r.Level));
        Assert.All(rows.Take(4), r => Assert.Equal(["No errors"], r.Lines));
        Assert.Equal(["No errors · all devices working"], rows[4].Lines);
        Assert.All(rows, r => Assert.Null(r.Advice));
        Assert.All(rows, r => Assert.Null(r.Sentence));
        Assert.All(rows, r => Assert.Empty(r.Quiet));
    }

    [Fact]
    public void Build_DeviceLines_NameOneRealMakerDevicePerPart()
    {
        var rows = Build();

        Assert.Equal("RTX 4060 Ti · driver dated 21 Nov 2026", rows.Row("Graphics").Device);
        Assert.Null(rows.Row("Drives").Device);                               // Windows' own drivers
        Assert.Null(rows.Row("Network").Device);                              // two real adapters
        Assert.Equal("Realtek USB Audio · driver dated 5 Nov 2024", rows.Row("Sound").Device);
        Assert.Null(rows.Row("Other").Device);
    }

    [Fact]
    public void Build_VirtualAdapterIsNeverNamed()
    {
        var devices = DriverSnap.Whitebox().Where(d => d.DeviceClass != "Net" || d.Service == "tapnordvpn").ToList();

        Assert.Null(Build(devices: devices).Row("Network").Device);
    }

    [Fact]
    public void Build_OneMakerDeviceWithoutADate_IsNamedAlone()
    {
        var devices = DriverSnap.WhiteboxWith("Realtek USB Audio", d => d with { DriverDate = null });

        Assert.Equal("Realtek USB Audio", Build(devices: devices).Row("Sound").Device);
    }

    [Fact]
    public void Build_GraphicsWithoutAnNvidiaCard_NamesTheFirstByName()
    {
        var devices = DriverSnap.Whitebox().Where(d => d.Service != "nvlddmkm").ToList();
        devices.Add(DriverSnap.Device("Intel(R) Arc(TM) A380", "Display", "igfxn", provider: "Intel Corporation", date: new DateOnly(2026, 1, 2)));

        Assert.Equal("Radeon(TM) Graphics · driver dated 22 Nov 2026", Build(devices: devices).Row("Graphics").Device);
    }

    [Fact]
    public void Build_OnlyEarlierTrouble_IsGreenWithAQuietLine()
    {
        var row = Build([DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(11, 17))]).Row("Graphics");

        Assert.Equal(Level.Green, row.Level);
        Assert.Equal(["No errors"], row.Lines);
        Assert.Equal(["Earlier: 1 driver error on 17 Nov"], row.Quiet);
        Assert.Null(row.Advice);
        Assert.Null(row.Sentence);
    }

    [Fact]
    public void Build_OneError_SaysAnError()
    {
        var row = Build([DriverSnap.Error("e2fnexpress", 5, DriverSnap.At(12, 6, 8))]).Row("Network");

        Assert.Equal(["Driver errors: 1, latest 6 Dec 08:00"], row.Lines);
        Assert.Equal("A network driver logged an error today", row.Sentence);
        Assert.Equal("If something is misbehaving, this driver is the first place to look. Otherwise nothing to do.", row.Advice);
    }

    [Fact]
    public void Build_GraphicsAdvice_NamesTheMakerOnlyWhenKnown()
    {
        var devices = DriverSnap.WhiteboxWith("NVIDIA GeForce RTX 4060 Ti", d => d with { Provider = "Matrox" });
        devices.RemoveAll(d => d.Service == "amduw23g");

        var row = Build(DriverLogs.Graphics(), devices).Row("Graphics");

        Assert.Equal(
            "Usually a hiccup in a 3D program. If programs keep closing, reinstalling the newest driver is the first thing to try.",
            row.Advice);
    }

    [Fact]
    public void Build_TwoKindsOfDriveTrouble_BothListed_AdviceForTheFirst()
    {
        var row = Build([DriverSnap.Error("disk", 153, DriverSnap.At(12, 5)), DriverSnap.Error("disk", 7, DriverSnap.At(12, 4))]).Row("Drives");

        Assert.Equal(["Bad-block errors: 1, latest 4 Dec 12:00", "Drive communication errors: 1, latest 5 Dec 12:00"], row.Lines);
        Assert.Equal("Often a USB stick or card on its way out. If nothing was plugged in, back up and check the drives.", row.Advice);
        Assert.Equal("A drive logged errors yesterday", row.Sentence);
    }

    [Fact]
    public void Build_DriveCommunication_HasItsOwnAdvice()
    {
        var row = Build([DriverSnap.Error("stornvme", 129, DriverSnap.At(12, 5))]).Row("Drives");

        Assert.Equal("Can be a loose cable or a failing drive. If it keeps happening, back up.", row.Advice);
    }

    [Fact]
    public void Build_DeviceFault_IsAmberWithReason()
    {
        var devices = DriverSnap.WhiteboxWith("Realtek Gaming 5GbE Family Controller", d => d with { ProblemCode = 43 });

        var row = Build(devices: devices).Row("Network");

        Assert.Equal(Level.Amber, row.Level);
        Assert.Equal(["Windows reports a problem with Realtek Gaming 5GbE Family Controller: it stopped after reporting a problem"], row.Lines);
        Assert.Equal("Windows reports a problem with Realtek Gaming 5GbE Family Controller", row.Sentence);
        Assert.Null(row.Advice);
    }

    [Theory]
    [InlineData(10, "it cannot start")]
    [InlineData(28, "no driver is installed")]
    [InlineData(31, "it stopped after reporting a problem")]
    [InlineData(39, "its driver is missing or damaged")]
    [InlineData(52, "its driver is not signed")]
    [InlineData(99, "problem code 99")]
    public void Build_FaultReasons(int code, string reason)
    {
        var devices = DriverSnap.WhiteboxWith("USB xHCI Compliant Host Controller", d => d with { ProblemCode = code });

        Assert.Equal(["Windows reports a problem with USB xHCI Compliant Host Controller: " + reason], Build(devices: devices).Row("Other").Lines);
    }

    [Fact]
    public void Build_UnknownDeviceWithNoDriver_IsAnAmberOtherRow()
    {
        var devices = DriverSnap.Whitebox();
        devices.Add(new DeviceFact("", "", null, 28, ""));

        var row = Build(devices: devices).Row("Other");

        Assert.Equal(Level.Amber, row.Level);
        Assert.Equal(["Windows reports a problem with Unknown device: no driver is installed"], row.Lines);
    }

    [Fact]
    public void Build_SwitchedOffDevice_IsQuietAndGreen()
    {
        var devices = DriverSnap.WhiteboxWith("TAP-NordVPN Windows Adapter V9", d => d with { ProblemCode = 22 });

        var row = Build(devices: devices).Row("Network");

        Assert.Equal(Level.Green, row.Level);
        Assert.Equal(["No errors"], row.Lines);
        Assert.Equal(["TAP-NordVPN Windows Adapter V9 is switched off"], row.Quiet);
    }

    [Fact]
    public void Build_EjectedDeviceStillPluggedIn_IsQuietAndGreen()
    {
        var devices = DriverSnap.WhiteboxWith("Realtek USB Audio", d => d with { ProblemCode = 47 });

        var row = Build(devices: devices).Row("Sound");

        Assert.Equal(Level.Green, row.Level);
        Assert.Equal(["No errors"], row.Lines);
        Assert.Equal(["Realtek USB Audio has been ejected and can be unplugged"], row.Quiet);
    }

    [Fact]
    public void Build_DeviceBeingRemoved_IsNotAFault()
    {
        var devices = DriverSnap.WhiteboxWith("Realtek USB Audio", d => d with { ProblemCode = 21 });

        var row = Build(devices: devices).Row("Sound");

        Assert.Equal(Level.Green, row.Level);
        Assert.Equal(["No errors"], row.Lines);
        Assert.Empty(row.Quiet);
    }

    [Fact]
    public void Build_DeviceWaitingForARestart_SaysSoInPlainWords()
    {
        var devices = DriverSnap.WhiteboxWith("Realtek USB Audio", d => d with { ProblemCode = 14 });

        var row = Build(devices: devices).Row("Sound");

        Assert.Equal(Level.Amber, row.Level);
        Assert.Equal(["Windows reports a problem with Realtek USB Audio: it needs a restart to finish setting up"], row.Lines);
    }

    [Fact]
    public void Build_UnsignedMainDriver_IsAmber()
    {
        var devices = DriverSnap.WhiteboxWith("Realtek USB Audio", d => d with { Signed = false });

        var row = Build(devices: devices).Row("Sound");

        Assert.Equal(Level.Amber, row.Level);
        Assert.Equal(["The driver for Realtek USB Audio is not signed."], row.Lines);
        Assert.Equal("The driver for Realtek USB Audio is not signed", row.Sentence);
    }

    [Fact]
    public void Build_UnsignedOrUnknownSignature_OnWindowsOwnOrOtherDevices_DoesNotColour()
    {
        var devices = DriverSnap.WhiteboxWith("USB xHCI Compliant Host Controller", d => d with { Signed = false, Provider = "Acme" });
        devices = devices.Select(d => d.Name == "Realtek USB Audio" ? d with { Signed = null } : d).ToList();

        Assert.All(Build(devices: devices), r => Assert.Equal(Level.Green, r.Level));
    }

    [Fact]
    public void Build_FaultThenTroubleThenUnsigned_InThatOrder()
    {
        var devices = DriverSnap.WhiteboxWith("NVIDIA GeForce RTX 4060 Ti", d => d with { ProblemCode = 43, Signed = false });

        var row = Build(DriverLogs.Graphics(), devices).Row("Graphics");

        Assert.Equal(3, row.Lines.Count);
        Assert.StartsWith("Windows reports a problem with NVIDIA GeForce RTX 4060 Ti", row.Lines[0]);
        Assert.StartsWith("Driver errors: 4", row.Lines[1]);
        Assert.Equal("The driver for NVIDIA GeForce RTX 4060 Ti is not signed.", row.Lines[2]);
        Assert.Equal("Windows reports a problem with NVIDIA GeForce RTX 4060 Ti", row.Sentence);
        Assert.NotNull(row.Advice);
    }

    [Fact]
    public void Build_LogUnavailable_GreyButFaultsStillShow()
    {
        var devices = DriverSnap.WhiteboxWith("USB xHCI Compliant Host Controller", d => d with { ProblemCode = 10 });

        var rows = Build(devices: devices, missing: Missing.Log);

        Assert.Equal(Level.Amber, rows.Row("Other").Level);
        Assert.All(rows.Take(4), r => Assert.Equal(Level.None, r.Level));
        Assert.All(rows.Take(4), r => Assert.Equal(["not available"], r.Lines));
        Assert.Equal("RTX 4060 Ti · driver dated 21 Nov 2026", rows.Row("Graphics").Device);
    }

    [Fact]
    public void Build_DevicesUnavailable_AllGrey()
    {
        var rows = Build(DriverLogs.Graphics(), missing: Missing.Devices);

        Assert.Equal(["Graphics", "Drives", "Network", "Sound", "Other"], rows.Select(r => r.Title));
        Assert.All(rows, r => Assert.Equal(Level.None, r.Level));
        Assert.All(rows, r => Assert.Equal(["not available"], r.Lines));
        Assert.All(rows, r => Assert.Null(r.Device));
    }

    [Fact]
    public void Build_DevicesUnavailable_GraphicsStoppedRespondingStillShows()
    {
        var rows = Build([DriverSnap.Warning("Display", 4101, DriverSnap.At(12, 5, 20, 15))], missing: Missing.Devices);

        var graphics = rows.Row("Graphics");
        Assert.Equal(Level.Amber, graphics.Level);
        Assert.Equal(["Driver errors: 1, latest 5 Dec 20:15"], graphics.Lines);
        Assert.Null(graphics.Device);
        Assert.All(rows.Where(r => r.Title != "Graphics"), r => Assert.Equal(Level.None, r.Level));
        Assert.All(rows.Where(r => r.Title != "Graphics"), r => Assert.Equal(["not available"], r.Lines));
    }

    [Fact]
    public void Build_DeviceWithUnknownState_IsNotCalledWorking()
    {
        var devices = DriverSnap.WhiteboxWith("USB xHCI Compliant Host Controller", d => d with { ProblemCode = DeviceFact.UnknownProblem });

        var row = Build(devices: devices).Row("Other");

        Assert.Equal(Level.Green, row.Level);
        Assert.Equal(["No errors"], row.Lines);
    }

    [Fact]
    public void Build_ServicesOrDumpsUnavailable_DoesNotGreyTheParts()
    {
        var rows = Build(missing: Missing.Services | Missing.Dumps | Missing.Hardware);

        Assert.All(rows, r => Assert.Equal(Level.Green, r.Level));
    }
}
