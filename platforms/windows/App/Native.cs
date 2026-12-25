using System.Runtime.InteropServices;

namespace Redeck;

/// <summary>The Windows calls used here, all documented on learn.microsoft.com except <see cref="IPolicyConfig"/>.</summary>
internal static class Native
{
    public delegate bool EnumWindowsProc(nint window, nint data);
    public delegate bool MonitorProc(nint monitor, nint dc, nint rect, nint data);
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] public struct MonitorInfo { public int Size; public Rect Monitor, Work; public uint Flags; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct MonitorInfoEx { public int Size; public Rect Monitor, Work; public uint Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Device; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DisplayDevice { public int Size; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Text; public uint Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Id; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Key; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct PhysicalMonitor { public nint Handle; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Description; }
    [StructLayout(LayoutKind.Sequential)] public struct MemoryStatus { public uint Length, Load; public ulong TotalPhys, AvailPhys, TotalPage, AvailPage, TotalVirtual, AvailVirtual, AvailExtended; }
    [StructLayout(LayoutKind.Sequential)] public struct PowerStatus { public byte Line, Flag, Percent, Saver; public int Life, FullLife; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct ReasonContext { public uint Version, Flags; public string Reason; private readonly nint a, b, c; }   // room for the larger half of the union
    [StructLayout(LayoutKind.Sequential)] public struct MouseInput { public int Dx, Dy; public uint Data, Flags, Time; public nint Extra; }
    [StructLayout(LayoutKind.Sequential)] public struct KeyInput { public ushort Key, Scan; public uint Flags, Time; public nint Extra; }
    [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MouseInput Mouse; [FieldOffset(0)] public KeyInput Key; }
    [StructLayout(LayoutKind.Sequential)] public struct Input { public uint Type; public InputUnion U; }
    [StructLayout(LayoutKind.Sequential)] public struct BitmapHeader { public int Size, Width, Height; public short Planes, Bits; public int Compression, ImageSize, X, Y, Used, Important; }

    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc p, nint data);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(nint w);
    [DllImport("user32.dll")] public static extern bool IsIconic(nint w);
    [DllImport("user32.dll")] public static extern bool ShowWindow(nint w, int how);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(nint w);
    [DllImport("user32.dll")] public static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] public static extern nint GetWindow(nint w, uint what);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(nint w, out uint pid);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern nint GetWindowLong(nint w, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(nint w, char[] text, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(nint w);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool SetWindowPos(nint w, nint after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(nint w, out Rect r);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(nint w, int what, out Rect r, int size);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(nint w, int what, out int v, int size);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(nint w, int what, ref int v, int size);
    [DllImport("user32.dll")] public static extern nint MonitorFromWindow(nint w, uint flags);
    [DllImport("user32.dll", EntryPoint = "GetMonitorInfoW")] public static extern bool GetMonitorInfo(nint m, ref MonitorInfo i);
    [DllImport("user32.dll", EntryPoint = "GetMonitorInfoW", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfoEx(nint m, ref MonitorInfoEx i);
    [DllImport("user32.dll", EntryPoint = "EnumDisplayDevicesW", CharSet = CharSet.Unicode)] public static extern bool EnumDisplayDevices(string device, uint n, ref DisplayDevice d, uint flags);
    [DllImport("dxva2.dll")] public static extern bool GetVCPFeatureAndVCPFeatureReply(nint m, byte code, nint type, out uint now, out uint max);
    [DllImport("dxva2.dll")] public static extern bool SetVCPFeature(nint m, byte code, uint v);
    [DllImport("dxva2.dll")] public static extern bool GetCapabilitiesStringLength(nint m, out uint n);
    [DllImport("dxva2.dll")] public static extern bool CapabilitiesRequestAndCapabilitiesReply(nint m, [Out] byte[] text, uint n);
    [DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(nint dc, nint clip, MonitorProc p, nint data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern nint SendMessageTimeout(nint w, uint msg, nint wp, string lp, uint flags, uint ms, out nint result);
    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")] private static extern nint SendMessageTimeout(nint w, uint msg, nint wp, nint lp, uint flags, uint ms, out nint result);
    public static void SendMessageTimeout(nint w, uint msg, nint wp, nint lp) => SendMessageTimeout(w, msg, wp, lp, 2, 2000, out _);
    [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, Input[] i, int size);
    [DllImport("user32.dll")] public static extern nint RegisterPowerSettingNotification(nint w, in Guid setting, uint flags);
    [DllImport("dxva2.dll")] public static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(nint m, out uint n);
    [DllImport("dxva2.dll")] public static extern bool GetPhysicalMonitorsFromHMONITOR(nint m, uint n, [Out] PhysicalMonitor[] a);
    [DllImport("dxva2.dll")] public static extern bool DestroyPhysicalMonitors(uint n, PhysicalMonitor[] a);
    [DllImport("dxva2.dll")] public static extern bool GetMonitorBrightness(nint m, out uint min, out uint now, out uint max);
    [DllImport("dxva2.dll")] public static extern bool SetMonitorBrightness(nint m, uint v);
    [DllImport("kernel32.dll")] public static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [DllImport("kernel32.dll")] public static extern bool GlobalMemoryStatusEx(ref MemoryStatus m);
    [DllImport("kernel32.dll")] public static extern bool GetSystemPowerStatus(out PowerStatus p);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern nint PowerCreateRequest(ref ReasonContext c);
    [DllImport("kernel32.dll")] public static extern bool PowerSetRequest(nint r, int type);
    [DllImport("kernel32.dll")] public static extern bool PowerClearRequest(nint r, int type);
    [DllImport("wtsapi32.dll", EntryPoint = "WTSQuerySessionInformationW")] public static extern bool WTSQuerySessionInformation(nint server, int session, int what, out nint buffer, out int bytes);
    [DllImport("wtsapi32.dll")] public static extern void WTSFreeMemory(nint p);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] public static extern void SHCreateItemFromParsingName(string path, nint bind, in Guid iid, [MarshalAs(UnmanagedType.Interface)] out object item);
    [DllImport("gdi32.dll")] public static extern bool DeleteObject(nint o);
    [DllImport("gdi32.dll")] public static extern int GetDIBits(nint dc, nint bitmap, uint start, uint lines, byte[]? bits, ref BitmapHeader h, uint usage);
    [DllImport("user32.dll")] public static extern nint GetDC(nint w);
    [DllImport("user32.dll")] public static extern int ReleaseDC(nint w, nint dc);

    public static void Send(params Input[] i) => SendInput((uint)i.Length, i, Marshal.SizeOf<Input>());
    public static Input Key(ushort k, bool up) => new() { Type = 1, U = new() { Key = new() { Key = k, Flags = up ? 2u : 0 } } };

    [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IShellItem
    {
        void BindToHandler(nint ctx, in Guid handler, in Guid iid, [MarshalAs(UnmanagedType.Interface)] out object result);
        void GetParent(out IShellItem parent);
        void GetDisplayName(uint how, [MarshalAs(UnmanagedType.LPWStr)] out string name);
        void GetAttributes(uint mask, out uint attributes);
        void Compare(IShellItem other, uint hint, out int order);
    }
    [ComImport, Guid("70629033-e363-4a28-a567-0db78006e6d7"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IEnumShellItems { [PreserveSig] int Next(uint n, out IShellItem? item, out uint got); [PreserveSig] int Skip(uint n); [PreserveSig] int Reset(); [PreserveSig] int Clone(out IEnumShellItems e); }
    [StructLayout(LayoutKind.Sequential)] public struct Size { public int W, H; }
    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IShellItemImageFactory { [PreserveSig] int GetImage(Size size, int flags, out nint bitmap); }

    /// <summary>Not documented by Microsoft; sound switchers have used it since Windows 7. When it fails, the Sound settings open instead.</summary>
    [ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IPolicyConfig
    {
        [PreserveSig] int GetMixFormat(); [PreserveSig] int GetDeviceFormat(); [PreserveSig] int ResetDeviceFormat(); [PreserveSig] int SetDeviceFormat(); [PreserveSig] int GetProcessingPeriod();
        [PreserveSig] int SetProcessingPeriod(); [PreserveSig] int GetShareMode(); [PreserveSig] int SetShareMode(); [PreserveSig] int GetPropertyValue(); [PreserveSig] int SetPropertyValue();
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
    }
    [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] public class PolicyConfig;
}
