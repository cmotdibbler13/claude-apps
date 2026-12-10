using System.ComponentModel;
using System.Management;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using Microsoft.Win32;
using PcMonitor.Core;

namespace PcMonitor.SystemHealth;

/// <summary>The set-up this chip relies on: AMD's steering service, Game Bar and Game Mode, the power plan, cores enabled.</summary>
internal static class SetupReaders
{
    private const string OptimiserService = "amd3dvcacheSvc";
    private const string GameBarFamily = "Microsoft.XboxGamingOverlay_8wekyb3d8bbwe";
    private const int ErrorServiceDoesNotExist = 1060;
    private const int ErrorInsufficientBuffer = 122;

    private static readonly Guid BalancedPlan = new("381b4222-f694-41f0-9685-ff5bb260df2e");

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetPackagesByPackageFamily(string packageFamilyName, ref uint count, IntPtr packageFullNames, ref uint bufferLength, IntPtr buffer);

    [DllImport("powrprof.dll")]
    private static extern uint PowerGetActiveScheme(IntPtr userRootPowerKey, out IntPtr activePolicyGuid);

    [DllImport("powrprof.dll")]
    private static extern uint PowerReadFriendlyName(IntPtr rootPowerKey, ref Guid schemeGuid, IntPtr subGroup, IntPtr setting, IntPtr buffer, ref uint bufferSize);

    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);

    /// <summary>
    /// A service that is not installed is simply "not running"; any other failure is an unknown.
    /// One that is still starting (just after Windows starts) counts as running: it is about to be.
    /// </summary>
    public static bool IsOptimiserRunning()
    {
        try
        {
            using var service = new ServiceController(OptimiserService);
            return service.Status is ServiceControllerStatus.Running or ServiceControllerStatus.StartPending;
        }
        catch (InvalidOperationException ex) when (ex.InnerException is Win32Exception { NativeErrorCode: ErrorServiceDoesNotExist })
        {
            return false;
        }
    }

    public static bool IsGameBarInstalled()
    {
        uint count = 0, length = 0;
        var result = GetPackagesByPackageFamily(GameBarFamily, ref count, IntPtr.Zero, ref length, IntPtr.Zero);
        if (result != 0 && result != ErrorInsufficientBuffer)
            throw new InvalidOperationException($"Could not look up Xbox Game Bar (error {result}).");
        return count > 0;
    }

    /// <summary>Game Mode is on unless it has been switched off; Windows only writes the value when it is changed.</summary>
    public static bool IsGameModeOn()
    {
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\GameBar");
        return key?.GetValue("AutoGameModeEnabled") is not int value || value != 0;
    }

    public static PowerPlan ReadPowerPlan()
    {
        var result = PowerGetActiveScheme(IntPtr.Zero, out var pointer);
        if (result != 0 || pointer == IntPtr.Zero)
            throw new InvalidOperationException($"Could not read the active power plan (error {result}).");
        try
        {
            var scheme = Marshal.PtrToStructure<Guid>(pointer);
            var balanced = scheme == BalancedPlan;
            return new PowerPlan(FriendlyName(scheme) ?? (balanced ? "Balanced" : "Custom"), balanced);
        }
        finally
        {
            LocalFree(pointer);
        }
    }

    private static string? FriendlyName(Guid scheme)
    {
        uint size = 0;
        PowerReadFriendlyName(IntPtr.Zero, ref scheme, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, ref size);
        if (size == 0 || size > 4096) return null;

        var buffer = Marshal.AllocHGlobal((int)size);
        try
        {
            if (PowerReadFriendlyName(IntPtr.Zero, ref scheme, IntPtr.Zero, IntPtr.Zero, buffer, ref size) != 0) return null;
            var name = Marshal.PtrToStringUni(buffer)?.Trim();
            return string.IsNullOrEmpty(name) ? null : name;
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    /// <summary>How many cores the chip has and how many the BIOS has left switched on.</summary>
    public static CoreCount ReadCoreCount()
    {
        int enabled = 0, total = 0;
        using var searcher = new ManagementObjectSearcher("SELECT NumberOfCores, NumberOfEnabledCore FROM Win32_Processor");
        using var results = searcher.Get();
        foreach (var item in results)
        {
            using (item)
            {
                total += Convert.ToInt32(item["NumberOfCores"]);
                enabled += Convert.ToInt32(item["NumberOfEnabledCore"]);
            }
        }
        if (total <= 0) throw new InvalidOperationException("Windows reported no processor.");
        return new CoreCount(enabled, total);
    }
}
