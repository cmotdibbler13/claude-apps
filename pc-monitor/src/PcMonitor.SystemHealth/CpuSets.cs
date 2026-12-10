using System.Runtime.InteropServices;

namespace PcMonitor.SystemHealth;

/// <summary>Asks Windows which threads it is resting ("parking") right now. Needs no administrator rights.</summary>
internal static class CpuSets
{
    private const int ErrorInsufficientBuffer = 122;

    // Layout of one SYSTEM_CPU_SET_INFORMATION entry.
    private const int SizeOffset = 0;
    private const int LogicalProcessorIndexOffset = 14;
    private const int FlagsOffset = 19;
    private const byte ParkedFlag = 0x01;

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetSystemCpuSetInformation(IntPtr information, uint bufferLength, out uint returnedLength, IntPtr process, uint flags);

    /// <summary>One entry per thread, in Windows' numbering from 0; true means parked.</summary>
    public static IReadOnlyList<bool> ReadParked()
    {
        if (GetSystemCpuSetInformation(IntPtr.Zero, 0, out var length, IntPtr.Zero, 0) || Marshal.GetLastWin32Error() != ErrorInsufficientBuffer)
            throw new InvalidOperationException("Could not size the CPU set information.");

        var buffer = Marshal.AllocHGlobal((int)length);
        try
        {
            if (!GetSystemCpuSetInformation(buffer, length, out length, IntPtr.Zero, 0))
                throw new InvalidOperationException($"Could not read the CPU set information (error {Marshal.GetLastWin32Error()}).");

            var parked = new SortedDictionary<int, bool>();
            var offset = 0;
            while (offset + FlagsOffset < length)
            {
                var size = Marshal.ReadInt32(buffer, offset + SizeOffset);
                if (size <= FlagsOffset) break;
                var index = Marshal.ReadByte(buffer, offset + LogicalProcessorIndexOffset);
                parked[index] = (Marshal.ReadByte(buffer, offset + FlagsOffset) & ParkedFlag) != 0;
                offset += size;
            }

            // A gap in the numbering leaves that thread "not parked": unknown counts as awake.
            var result = new bool[parked.Count == 0 ? 0 : parked.Keys.Max() + 1];
            foreach (var (index, isParked) in parked) result[index] = isParked;
            return result;
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }
}
