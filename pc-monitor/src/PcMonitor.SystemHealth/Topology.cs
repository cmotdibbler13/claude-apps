using System.Runtime.InteropServices;
using System.Runtime.Intrinsics.X86;
using PcMonitor.Core;

namespace PcMonitor.SystemHealth;

/// <summary>Asks Windows which threads make up each core and how much top-level (L3) cache each core shares.</summary>
internal static class Topology
{
    private const int RelationProcessorCore = 0;
    private const int RelationCache = 2;
    private const int ErrorInsufficientBuffer = 122;

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetLogicalProcessorInformationEx(int relationship, IntPtr buffer, ref uint returnedLength);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentThread();

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern UIntPtr SetThreadAffinityMask(IntPtr thread, UIntPtr mask);

    public static CpuTopology Read()
    {
        // Each core: the set of threads (bits of the mask) it runs. Only processor group 0 is
        // read, which holds up to 64 threads.
        var coreMasks = new List<ulong>();
        foreach (var entry in Entries(RelationProcessorCore))
        {
            if (Marshal.ReadInt16(entry, 40) == 0) coreMasks.Add((ulong)Marshal.ReadInt64(entry, 32));
        }

        // Each level-3 cache: its size and the threads that share it.
        var caches = new List<(ulong Mask, long Bytes)>();
        foreach (var entry in Entries(RelationCache))
        {
            if (Marshal.ReadByte(entry, 8) != 3 || Marshal.ReadInt16(entry, 48) != 0) continue;
            caches.Add(((ulong)Marshal.ReadInt64(entry, 40), (uint)Marshal.ReadInt32(entry, 12)));
        }

        var apicIds = ReadApicIds(coreMasks.Aggregate(0UL, (all, m) => all | m));

        var cores = coreMasks
            .Where(m => m != 0)
            .OrderBy(m => ulong.TrailingZeroCount(m))
            .Select((mask, i) =>
            {
                var threads = Bits(mask);
                var l3 = caches.FirstOrDefault(c => (c.Mask & mask) != 0).Bytes;
                var ids = threads.Where(apicIds.ContainsKey).Select(t => apicIds[t]).ToList();
                return new CoreInfo(i + 1, threads, l3, ids);
            })
            .ToList();
        if (cores.Count == 0) throw new InvalidOperationException("Windows reported no processor cores.");
        return new CpuTopology(cores);
    }

    private static List<int> Bits(ulong mask)
    {
        var bits = new List<int>();
        for (var i = 0; i < 64; i++)
        {
            if ((mask & (1UL << i)) != 0) bits.Add(i);
        }
        return bits;
    }

    /// <summary>Walks the variable-length entries Windows returns. The buffer is freed when the walk ends.</summary>
    private static IEnumerable<IntPtr> Entries(int relationship)
    {
        uint length = 0;
        if (GetLogicalProcessorInformationEx(relationship, IntPtr.Zero, ref length) || Marshal.GetLastWin32Error() != ErrorInsufficientBuffer)
            throw new InvalidOperationException("Could not size the processor information.");

        var buffer = Marshal.AllocHGlobal((int)length);
        try
        {
            if (!GetLogicalProcessorInformationEx(relationship, buffer, ref length))
                throw new InvalidOperationException($"Could not read the processor information (error {Marshal.GetLastWin32Error()}).");

            var offset = 0;
            while (offset + 8 <= length)
            {
                var size = Marshal.ReadInt32(buffer, offset + 4);
                if (size <= 0) break;
                yield return buffer + offset;
                offset += size;
            }
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    /// <summary>
    /// The hardware's own ID for each thread, which is how Windows names a core in an error report.
    /// Found by running briefly on each thread in turn (on a thread of our own, so nothing else is
    /// moved) and asking the processor. Any failure gives an empty result: the page then leaves the
    /// core out of an error line instead of guessing.
    /// </summary>
    private static Dictionary<int, int> ReadApicIds(ulong threadMask)
    {
        var ids = new Dictionary<int, int>();
        if (!X86Base.IsSupported || X86Base.CpuId(0, 0).Eax < 0xB) return ids;

        var worker = new Thread(() =>
        {
            try
            {
                foreach (var thread in Bits(threadMask))
                {
                    if (SetThreadAffinityMask(GetCurrentThread(), (UIntPtr)(1UL << thread)) == UIntPtr.Zero)
                    {
                        ids.Clear();
                        return;
                    }
                    Thread.Yield();
                    ids[thread] = X86Base.CpuId(0xB, 0).Edx;
                }
            }
            catch (Exception)
            {
                ids.Clear();
            }
        })
        { IsBackground = true, Name = "PC Monitor topology" };
        worker.Start();
        if (!worker.Join(TimeSpan.FromSeconds(5))) return [];
        return ids;
    }
}
