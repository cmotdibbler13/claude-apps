using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using PcMonitor.Core;

namespace PcMonitor.App;

public partial class MainWindow : Window
{
    private const double OpenHeight = 940;

    /// <summary>The frame around the "Show everything" list: its padding, border and the gap above it.</summary>
    private const double EverythingChrome = 38;

    private readonly MainViewModel _viewModel;

    public MainWindow()
    {
        InitializeComponent();

        var app = (App)Application.Current;
        _viewModel = new MainViewModel(app.Engine, app.Cores, app.Drivers, app.Settings, app.IsLimited, Dispatcher);
        _viewModel.PropertyChanged += OnViewModelChanged;
        _viewModel.Drivers.PropertyChanged += OnDriversChanged;
        // A new check can make the rows taller or shorter, and another screen can be a different height: fit the list again.
        _viewModel.Drivers.Applied += () => Dispatcher.BeginInvoke(FitEverythingList, DispatcherPriority.Loaded);
        LocationChanged += (_, _) => FitEverythingList();
        if (app.IsDemo) Title += " (demo)";   // a demo copy shows made-up readings: never mistake it for the real one
        DataContext = _viewModel;

        _viewModel.Start();
    }

    internal MainViewModel ViewModel => _viewModel;

    /// <summary>Set by the app when it is really exiting; otherwise closing just hides to the tray.</summary>
    internal bool AllowClose { get; set; }

    protected override void OnClosing(CancelEventArgs e)
    {
        if (!AllowClose)
        {
            e.Cancel = true;
            Hide();         // the app keeps watching from the tray
        }
        base.OnClosing(e);
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);

        // Ask Windows for a dark title bar to match the window.
        var handle = new WindowInteropHelper(this).Handle;
        var enabled = 1;
        _ = DwmSetWindowAttribute(handle, DwmUseImmersiveDarkMode, ref enabled, sizeof(int));
    }

    private void OnViewModelChanged(object? sender, PropertyChangedEventArgs e)
    {
        // Back on the Drivers page: fit its list once the page has been laid out.
        if (e.PropertyName == nameof(MainViewModel.IsDriversPage) && _viewModel.IsDriversPage)
            Dispatcher.BeginInvoke(FitEverythingList, DispatcherPriority.Loaded);
        if (e.PropertyName != nameof(MainViewModel.IsAllSensorsOpen)) return;

        if (_viewModel.IsAllSensorsOpen)
        {
            // Open: a fixed, taller window that can be stretched vertically.
            SizeToContent = SizeToContent.Manual;
            ResizeMode = ResizeMode.CanResize;
            MinHeight = 640;
            Height = Math.Min(OpenHeight, SystemParameters.WorkArea.Height - 40);
            if (Top + Height > SystemParameters.WorkArea.Bottom)
                Top = Math.Max(SystemParameters.WorkArea.Top, SystemParameters.WorkArea.Bottom - Height);
        }
        else
        {
            // Closed, or on another page: shrink back to fit what is showing.
            MinHeight = 0;
            ResizeMode = ResizeMode.CanMinimize;
            SizeToContent = SizeToContent.Height;
        }
    }

    /// <summary>The Drivers page grows with what it has to say; its list gives way so the window stays on the screen.</summary>
    private void OnDriversChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(DriversViewModel.ShowEverything)) FitEverythingList();
    }

    private void FitEverythingList()
    {
        var handle = new WindowInteropHelper(this).Handle;
        if (handle == IntPtr.Zero || ActualHeight <= 0 || !_viewModel.IsDriversPage) return;   // measured against the Drivers page only

        // The screen this window is on, in the window's own units.
        var screen = System.Windows.Forms.Screen.FromHandle(handle).WorkingArea.Height / VisualTreeHelper.GetDpi(this).DpiScaleY;
        var open = EverythingPanel.IsVisible && EverythingPanel.ActualHeight > 0;
        var rest = open ? ActualHeight - EverythingScroll.ActualHeight : ActualHeight + EverythingChrome;
        EverythingScroll.MaxHeight = PageFit.ListHeight(screen, rest);
    }

    private void OnRestartAsAdministrator(object sender, RoutedEventArgs e)
    {
        var app = (App)Application.Current;
        app.RestartAsAdministrator();
    }

    private const int DwmUseImmersiveDarkMode = 20;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
}
