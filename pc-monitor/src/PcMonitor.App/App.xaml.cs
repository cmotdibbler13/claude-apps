using System.IO;
using System.Windows;
using System.Windows.Threading;
using PcMonitor.Core;
using PcMonitor.Hardware;
using PcMonitor.SystemHealth;

namespace PcMonitor.App;

public partial class App : Application
{
    private SingleInstance? _instance;
    private string _instanceKey = StartupDecision.InstanceKey(StartupAction.RunNormal);
    private ISensorSource? _source;
    private TrayIcon? _tray;
    private bool _errorShown;

    internal MonitorEngine Engine { get; private set; } = null!;
    internal CoresFeed Cores { get; private set; } = null!;

    internal DriversFeed Drivers { get; private set; } = null!;
    internal Settings Settings { get; private set; } = new();

    /// <summary>True when running without administrator rights, so some sensors are missing.</summary>
    internal bool IsLimited { get; private set; }

    internal bool IsDemo { get; private set; }
    internal bool StartInTray { get; private set; }

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        DispatcherUnhandledException += OnDispatcherUnhandledException;
        AppDomain.CurrentDomain.UnhandledException += (_, args) => LogError(args.ExceptionObject as Exception);

        var plan = StartupDecision.Decide(e.Args, Elevation.IsElevated);

        if (plan.Action == StartupAction.Dump)
        {
            Shutdown(DumpCommand.Run(plan.DumpPath!, () => new LhmSensorSource(), LoadSettings().Limits, new WindowsSystemFacts(), new WindowsDriverFacts()));
            return;
        }

        // Check for a running copy before asking for administrator rights, so opening the app
        // a second time brings the first window forward instead of showing an approval prompt.
        _instanceKey = StartupDecision.InstanceKey(plan.Action);
        if (SingleInstance.ExistsElsewhere(_instanceKey))
        {
            SingleInstance.SignalExisting(_instanceKey);
            Shutdown();
            return;
        }

        var action = plan.Action;
        if (action == StartupAction.RelaunchElevated)
        {
            if (Elevation.TryRelaunchElevated(e.Args))
            {
                Shutdown();
                return;
            }
            action = StartupAction.RunLimited;   // the approval prompt was declined: carry on with what we can read
        }

        _instance = SingleInstance.TryAcquire(_instanceKey);
        if (_instance is null)
        {
            SingleInstance.SignalExisting(_instanceKey);
            Shutdown();
            return;
        }

        IsDemo = action == StartupAction.RunDemo;
        IsLimited = action == StartupAction.RunLimited;
        StartInTray = plan.StartInTray;
        Settings = LoadSettings();
        _source = CreateSource(action, plan.DemoHot);
        Engine = new MonitorEngine(_source, Settings.Limits, TimeSpan.FromSeconds(Settings.HoldSeconds));
        ISystemFacts facts = IsDemo ? new SampleSystemFacts(plan.DemoHot, plan.DemoProblem) : new WindowsSystemFacts();
        Cores = new CoresFeed(facts, Settings.Limits.Cpu);
        IDriverFacts drivers = IsDemo ? new SampleDriverFacts(plan.DemoProblem) : new WindowsDriverFacts();
        Drivers = new DriversFeed(drivers, facts);

        var window = new MainWindow();
        MainWindow = window;
        _instance.ShowRequested += () => Dispatcher.BeginInvoke(ShowMainWindow);

        _tray = new TrayIcon(ShowMainWindow, ExitApp, StartupBlockedReason(), Settings.HoldSeconds);
        window.ViewModel.FrameApplied += _tray.Apply;
        window.ViewModel.RefreshFailed += _tray.ShowProblem;

        if (!StartInTray) window.Show();
    }

    /// <summary>Why "Start with Windows" cannot be changed right now, or null if it can.</summary>
    private string? StartupBlockedReason()
    {
        if (IsDemo) return "Not available in the demo";
        if (!Elevation.IsElevated) return "Needs PC Monitor to be running with administrator rights";

        // The task starts this program with administrator rights at every sign-in, so it must not
        // point at a copy that can be changed without those rights (a build folder, a download).
        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        return StartupTaskXml.IsProtectedLocation(Environment.ProcessPath, programFiles)
            ? null
            : "Only available in the installed copy";
    }

    /// <summary>Really exit (the tray menu's Exit), as opposed to hiding the window.</summary>
    internal void ExitApp()
    {
        if (MainWindow is MainWindow window)
        {
            window.ViewModel.Stop();
            window.AllowClose = true;
            window.Close();
        }
        Shutdown();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _tray?.Dispose();
        Cores?.Dispose();
        Drivers?.Dispose();
        _source?.Dispose();
        _instance?.Dispose();
        base.OnExit(e);
    }

    internal void ShowMainWindow()
    {
        if (MainWindow is not { } window) return;
        window.Show();
        if (window.WindowState == WindowState.Minimized) window.WindowState = WindowState.Normal;
        window.Activate();
        window.Topmost = true;      // nudge it above other windows, then release
        window.Topmost = false;
    }

    /// <summary>
    /// From limited mode: start a copy with administrator rights and close this one.
    /// If the approval prompt is declined, this copy simply carries on.
    /// </summary>
    internal void RestartAsAdministrator()
    {
        // Let go of the single-instance slot first, or the new copy would defer to this one.
        _instance?.Dispose();
        _instance = null;

        var args = Environment.GetCommandLineArgs().Skip(1)
            .Where(a => !string.Equals(a, "--no-elevate", StringComparison.OrdinalIgnoreCase))
            .ToArray();
        if (Elevation.TryRelaunchElevated(args))
        {
            ExitApp();
            return;
        }

        _instance = SingleInstance.TryAcquire(_instanceKey);
        if (_instance is not null) _instance.ShowRequested += () => Dispatcher.BeginInvoke(ShowMainWindow);
    }

    private static ISensorSource CreateSource(StartupAction action, bool demoHot)
    {
        if (action == StartupAction.RunDemo) return new DemoSensorSource(demoHot);
        try
        {
            return new LhmSensorSource();
        }
        catch (Exception ex)
        {
            LogError(ex);
            return new FailedSensorSource(ex);
        }
    }

    private static Settings LoadSettings()
    {
        var path = SettingsStore.DefaultPath;
        var settings = SettingsStore.Load(path);
        if (!File.Exists(path))
        {
            try
            {
                SettingsStore.Save(path, settings);   // leave a file to edit
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
            }
        }
        return settings;
    }

    private void OnDispatcherUnhandledException(object sender, DispatcherUnhandledExceptionEventArgs e)
    {
        LogError(e.Exception);
        e.Handled = true;
        if (_errorShown) return;
        _errorShown = true;
        MessageBox.Show(
            "PC Monitor hit a problem and may not be showing everything.\n\n" + e.Exception.Message +
            "\n\nDetails were saved to:\n" + ErrorLog.FilePath,
            "PC Monitor", MessageBoxButton.OK, MessageBoxImage.Warning);
    }

    private static void LogError(Exception? ex) => ErrorLog.Write(ex);
}
