using System.Runtime.InteropServices;
using System.Text;

namespace MLide;

// mlidecore.dll: the simulator and CS SeriaLink, the same C++ as the Mac app
// (../mLIDE.macOS/mLIDE/Core)
internal static class Core
{
    private const string Dll = "mlidecore";

    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern void sim_start(byte[] code);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern void sim_stop();
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern int sim_take_output(byte[] o, int max);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern void sim_pins(int[] level, int[] mode);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern void sim_set_pin(int pin, int level);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern void sim_set_adc(int channel, int value);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)] public static extern bool sim_take_end(out int error, out int line, byte[] message, int max);

    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern void board_list(byte[] o, int max);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)] public static extern bool board_open(byte[] serial);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern void board_close();
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)] public static extern bool board_connected();
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] public static extern int board_take(byte[] o, int max);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)] public static extern bool board_write(byte[] data, int length);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)] public static extern bool board_order(byte order);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)] public static extern bool board_version(byte[] o, int max);

    public static byte[] CString(string text) => Encoding.UTF8.GetBytes(text + "\0");
    public static string Text(byte[] buffer)
    {
        int end = System.Array.IndexOf(buffer, (byte)0);
        return Encoding.UTF8.GetString(buffer, 0, end < 0 ? buffer.Length : end);
    }
}
