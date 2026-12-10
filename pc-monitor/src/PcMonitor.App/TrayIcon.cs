using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>
/// The tray icon: a dot in the colour of the overall status, a tooltip with the two main
/// temperatures, a notification when a part stays in the red, and a small menu.
/// </summary>
internal sealed class TrayIcon : IDisposable
{
    private readonly NotifyIcon _icon;
    private readonly ToolStripMenuItem _startWithWindows;
    private readonly bool _canChangeStartup;
    private bool _problem;
    private readonly int _holdSeconds;
    private Level? _shownLevel;
    private IntPtr _iconHandle;

    /// <param name="startupBlockedReason">Why "Start with Windows" cannot be changed, or null if it can.</param>
    public TrayIcon(Action open, Action exit, string? startupBlockedReason, int holdSeconds)
    {
        var canChangeStartup = startupBlockedReason is null;
        _canChangeStartup = canChangeStartup;
        _holdSeconds = holdSeconds;

        var openItem = new ToolStripMenuItem("Open", null, (_, _) => open());
        openItem.Font = new Font(openItem.Font, System.Drawing.FontStyle.Bold);

        _startWithWindows = new ToolStripMenuItem("Start with Windows", null, (_, _) => ToggleStartWithWindows())
        {
            Enabled = canChangeStartup,
            ToolTipText = startupBlockedReason ?? "",
        };

        var menu = new ContextMenuStrip();
        menu.Items.Add(openItem);
        menu.Items.Add(_startWithWindows);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem("Exit", null, (_, _) => exit()));
        menu.Opening += (_, _) => _startWithWindows.Checked = StartupTask.IsEnabled();

        _icon = new NotifyIcon { Text = "PC Monitor", ContextMenuStrip = menu };
        _icon.MouseClick += (_, e) =>
        {
            if (e.Button == MouseButtons.Left) open();
        };
        _icon.BalloonTipClicked += (_, _) => open();

        SetLevel(Level.None);
        _icon.Visible = true;
    }

    /// <summary>Call on the UI thread after each refresh.</summary>
    public void Apply(Frame frame)
    {
        _problem = false;
        SetLevel(frame.Overall);
        _icon.Text = TrayText.Tooltip(frame.Rows);

        foreach (var part in frame.NewlyRed)
        {
            var title = frame.Rows.FirstOrDefault(r => r.Part == part)?.Title ?? part.ToString();
            _icon.ShowBalloonTip(8000, "PC Monitor", TrayText.Notification(title, _holdSeconds), ToolTipIcon.Warning);
        }
    }

    /// <summary>A refresh could not be shown: go grey rather than keep the last colour.</summary>
    public void ShowProblem()
    {
        if (_problem) return;
        _problem = true;
        try
        {
            SetLevel(Level.None);
            _icon.Text = "PC Monitor: display problem";
        }
        catch (Exception)
        {
            // The tray itself may be what failed.
        }
    }

    public void Dispose()
    {
        _icon.Visible = false;
        _icon.ContextMenuStrip?.Dispose();
        _icon.Dispose();
        ReleaseIcon();
    }

    private void ToggleStartWithWindows()
    {
        if (!_canChangeStartup) return;

        var exe = Environment.ProcessPath;
        var ok = StartupTask.IsEnabled()
            ? StartupTask.Disable()
            : exe is not null && StartupTask.Enable(exe);

        if (!ok)
        {
            _icon.ShowBalloonTip(8000, "PC Monitor", "Windows would not let the start-with-Windows setting be changed.", ToolTipIcon.Warning);
        }
    }

    /// <summary>Redraws the dot only when the level changes.</summary>
    private void SetLevel(Level level)
    {
        if (_shownLevel == level) return;
        _shownLevel = level;

        var colour = level switch
        {
            Level.Green => Color.FromArgb(0x3F, 0xB9, 0x50),
            Level.Amber => Color.FromArgb(0xD2, 0x99, 0x22),
            Level.Red => Color.FromArgb(0xF8, 0x51, 0x49),
            _ => Color.FromArgb(0x8B, 0x94, 0x9E),
        };

        using var bitmap = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bitmap))
        using (var fill = new SolidBrush(colour))
        using (var edge = new Pen(Color.FromArgb(160, 0, 0, 0), 1.5f))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);
            g.FillEllipse(fill, 4, 4, 24, 24);
            g.DrawEllipse(edge, 4, 4, 24, 24);
        }

        var handle = bitmap.GetHicon();
        _icon.Icon = Icon.FromHandle(handle);
        ReleaseIcon();              // the previous one
        _iconHandle = handle;
    }

    private void ReleaseIcon()
    {
        if (_iconHandle == IntPtr.Zero) return;
        DestroyIcon(_iconHandle);
        _iconHandle = IntPtr.Zero;
    }

    [DllImport("user32.dll")]
    private static extern bool DestroyIcon(IntPtr handle);
}
