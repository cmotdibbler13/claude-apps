namespace PcMonitor.Core;

/// <summary>
/// Runs a step, waits, and runs it again until cancelled. A step that throws is reported and
/// the loop carries on: one bad refresh must never leave the monitor frozen but looking alive.
/// </summary>
public static class PollLoop
{
    /// <summary>One step at a time: a slow step delays the next one instead of overlapping it.</summary>
    public static async Task RunAsync(Func<Task> step, Action<Exception> onError, TimeSpan interval, CancellationToken token)
    {
        using var timer = new PeriodicTimer(interval);
        try
        {
            do
            {
                try
                {
                    await step().ConfigureAwait(false);
                }
                catch (OperationCanceledException) when (token.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception ex)
                {
                    try
                    {
                        onError(ex);
                    }
                    catch (Exception)
                    {
                        // Reporting is best effort; the loop matters more.
                    }
                }
            }
            while (await timer.WaitForNextTickAsync(token).ConfigureAwait(false));
        }
        catch (OperationCanceledException)
        {
        }
    }
}
