using System.Security.AccessControl;
using System.Security.Principal;

namespace PcMonitor.App;

/// <summary>
/// Keeps the app to one running copy. A second launch signals the first to show its window.
/// The key comes from <see cref="PcMonitor.Core.StartupDecision.InstanceKey"/>: demo copies have their own.
/// The named objects are opened up to the current user so a copy started without administrator
/// rights can see and signal a copy that has them.
/// </summary>
internal sealed class SingleInstance : IDisposable
{
    private static string MutexName(string key) => $@"Local\{key}.SingleInstance";
    private static string EventName(string key) => $@"Local\{key}.Show";

    private readonly Mutex _mutex;
    private readonly EventWaitHandle _show;
    private readonly CancellationTokenSource _stop = new();

    private SingleInstance(Mutex mutex, EventWaitHandle show)
    {
        _mutex = mutex;
        _show = show;
        var listener = new Thread(Listen) { IsBackground = true, Name = "PcMonitor.ShowListener" };
        listener.Start();
    }

    /// <summary>Raised on a background thread when another launch asks this copy to show itself.</summary>
    public event Action? ShowRequested;

    /// <summary>True when another copy of the app is already running in this session.</summary>
    public static bool ExistsElsewhere(string key)
    {
        try
        {
            if (!Mutex.TryOpenExisting(MutexName(key), out var existing)) return false;
            existing.Dispose();
            return true;
        }
        catch (UnauthorizedAccessException)
        {
            return true;   // it exists, we just may not open it
        }
    }

    /// <summary>Claims the single-instance slot, or returns null if another copy already holds it.</summary>
    public static SingleInstance? TryAcquire(string key)
    {
        try
        {
            using var identity = WindowsIdentity.GetCurrent();
            var user = identity.User!;

            var mutexSecurity = new MutexSecurity();
            mutexSecurity.AddAccessRule(new MutexAccessRule(user, MutexRights.FullControl, AccessControlType.Allow));
            var mutex = MutexAcl.Create(initiallyOwned: false, MutexName(key), out var createdNew, mutexSecurity);
            if (!createdNew)
            {
                mutex.Dispose();
                return null;
            }

            var eventSecurity = new EventWaitHandleSecurity();
            eventSecurity.AddAccessRule(new EventWaitHandleAccessRule(user, EventWaitHandleRights.FullControl, AccessControlType.Allow));
            var show = EventWaitHandleAcl.Create(false, EventResetMode.AutoReset, EventName(key), out _, eventSecurity);

            return new SingleInstance(mutex, show);
        }
        catch (UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>Asks the running copy to show its window. Does nothing if it cannot be reached.</summary>
    public static void SignalExisting(string key)
    {
        try
        {
            if (EventWaitHandle.TryOpenExisting(EventName(key), out var show))
            {
                using (show) show.Set();
            }
        }
        catch (UnauthorizedAccessException)
        {
        }
    }

    public void Dispose()
    {
        _stop.Cancel();
        _show.Set();            // wake the listener so it can end
        _show.Dispose();
        _mutex.Dispose();
    }

    private void Listen()
    {
        try
        {
            while (true)
            {
                _show.WaitOne();
                if (_stop.IsCancellationRequested) return;
                ShowRequested?.Invoke();
            }
        }
        catch (ObjectDisposedException)
        {
        }
    }
}
