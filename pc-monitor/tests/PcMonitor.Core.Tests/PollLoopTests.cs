using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class PollLoopTests
{
    private static readonly TimeSpan Fast = TimeSpan.FromMilliseconds(5);

    [Fact]
    public async Task RunAsync_WhenAStepThrows_ReportsItAndKeepsGoing()
    {
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var steps = 0;
        var errors = new List<Exception>();

        await PollLoop.RunAsync(
            () =>
            {
                steps++;
                if (steps == 1) throw new InvalidOperationException("bad frame");
                if (steps == 4) stop.Cancel();
                return Task.CompletedTask;
            },
            errors.Add, Fast, stop.Token);

        Assert.True(steps >= 4, $"only {steps} steps ran");
        Assert.Equal("bad frame", Assert.Single(errors).Message);
    }

    [Fact]
    public async Task RunAsync_WhenTheErrorHandlerItselfThrows_StillKeepsGoing()
    {
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var steps = 0;

        await PollLoop.RunAsync(
            () =>
            {
                steps++;
                if (steps == 3) stop.Cancel();
                throw new InvalidOperationException("always");
            },
            _ => throw new InvalidOperationException("handler broke"), Fast, stop.Token);

        Assert.True(steps >= 3);
    }

    [Fact]
    public async Task RunAsync_WhenCancelled_EndsQuietly()
    {
        using var stop = new CancellationTokenSource();
        var errors = 0;

        var loop = PollLoop.RunAsync(
            async () => await Task.Delay(Timeout.Infinite, stop.Token), _ => errors++, Fast, stop.Token);
        stop.Cancel();
        await loop;

        Assert.Equal(0, errors);
    }
}
