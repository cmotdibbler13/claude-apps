using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>Canned readings for --demo: lets the window be tried without touching the hardware.</summary>
internal sealed class DemoSensorSource(bool hot) : ISensorSource
{
    public Snapshot Read() => SampleData.Whitebox(DateTimeOffset.Now, hot);

    public void Dispose()
    {
    }
}

/// <summary>Stands in when the real sensor engine could not be started; every read reports why.</summary>
internal sealed class FailedSensorSource(Exception reason) : ISensorSource
{
    public Snapshot Read() => throw new InvalidOperationException(reason.Message, reason);

    public void Dispose()
    {
    }
}
