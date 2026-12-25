using System.Management;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Redeck;

/// <summary>Brightness, dark mode, keep awake, lock and display state.</summary>
internal sealed class Screen : System.Windows.Forms.NativeWindow
{
    private readonly nint stayAwake; private volatile bool locked; private double? level; private DateTime levelAt; private double? wanted; private int setting; private readonly object gate = new();
    public bool Asleep { get; private set; }
    public bool Awake { get; private set; }

    /// <summary>On the main thread: its window hears about the display's state.</summary>
    public Screen()
    {
        CreateHandle(new()); Native.RegisterPowerSettingNotification(Handle, new("6fe69556-704a-47a0-8f24-c28d936fda47"), 0);   // GUID_CONSOLE_DISPLAY_STATE
        var c = new Native.ReasonContext { Flags = 1, Reason = "Keep Awake was turned on in Redeck" }; stayAwake = Native.PowerCreateRequest(ref c);
        locked = AskLocked(); SystemEvents.SessionSwitch += (_, e) => locked = e.Reason switch { SessionSwitchReason.SessionLock or SessionSwitchReason.ConsoleDisconnect or SessionSwitchReason.RemoteDisconnect or SessionSwitchReason.SessionLogoff => true, SessionSwitchReason.SessionUnlock or SessionSwitchReason.SessionLogon => false, _ => AskLocked() };
    }
    protected override void WndProc(ref System.Windows.Forms.Message m)
    {
        if (m.Msg == 0x218 && m.WParam == 0x8013 && m.LParam != 0) Asleep = Marshal.ReadInt32(m.LParam, 20) == 0;   // POWERBROADCAST_SETTING: a GUID, a length, then 0 off, 1 on, 2 dimmed
        base.WndProc(ref m);
    }

    public bool Locked => locked || AskLocked();
    /// <summary>WTSINFOEX: level, session id, state, then the flags: 0 locked, 1 unlocked. Unknown counts as locked.</summary>
    private static bool AskLocked()
    {
        if (!Native.WTSQuerySessionInformation(0, -1, 25, out var p, out var n)) return true;
        try { return n < 20 || Marshal.ReadInt32(p, 16) != 1; } finally { Native.WTSFreeMemory(p); }
    }

    // ---------- display off and on

    public void Sleep() => Native.SendMessageTimeout(Handle, 0x112, 0xF170, 2);
    /// <summary>The smallest possible mouse move and back: Windows turns the display on for input only. The lock screen stays.</summary>
    public static void Wake() => Native.Send(new() { U = new() { Mouse = new() { Dx = 1, Flags = 1 } } }, new() { U = new() { Mouse = new() { Dx = -1, Flags = 1 } } });
    public void ToggleAwake() { Awake = !Awake; foreach (var kind in new[] { 0, 1 }) _ = Awake ? Native.PowerSetRequest(stayAwake, kind) : Native.PowerClearRequest(stayAwake, kind); }

    // ---------- dark mode: Windows documents how to read it, not how to set it. These are the values its Settings write.

    private const string Themes = @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
    public static bool Dark { get { using var k = Registry.CurrentUser.OpenSubKey(Themes); return k?.GetValue("AppsUseLightTheme") is 0; } }
    public static void ToggleDark()
    {
        var light = Dark ? 1 : 0; using (var k = Registry.CurrentUser.CreateSubKey(Themes)) foreach (var n in new[] { "AppsUseLightTheme", "SystemUsesLightTheme" }) k.SetValue(n, light, RegistryValueKind.DWord);
        Native.SendMessageTimeout(0xFFFF, 0x1A, 0, "ImmersiveColorSet", 2, 500, out _);
    }

    // ---------- brightness: WMI for a built-in screen, DDC/CI for monitors that listen to it

    public double? Brightness { get { lock (gate) { if (DateTime.UtcNow - levelAt > TimeSpan.FromSeconds(30) && setting == 0) { levelAt = DateTime.UtcNow; level = BuiltIn(null) ?? Monitors(null); } return level; } } }
    /// <summary>A finger sends many values; only the newest waiting one is used, because a monitor needs time for each.</summary>
    public void SetBrightness(double v)
    {
        lock (gate) { wanted = level = Math.Clamp(v, 0, 1); levelAt = DateTime.UtcNow; if (setting++ > 0) { setting = 1; return; } }
        Task.Run(() =>
        {
            while (true)
            {
                double w; lock (gate) { if (wanted is not { } x) { setting = 0; return; } w = x; wanted = null; }
                try { if (BuiltIn(w) is null) Monitors(w); } catch (Exception e) { Log.Write(e); }
            }
        });
    }
    private static double? BuiltIn(double? set)
    {
        try
        {
            var scope = new ManagementScope(@"root\wmi"); double? now = null;
            using (var q = new ManagementObjectSearcher(scope, new ObjectQuery("SELECT CurrentBrightness FROM WmiMonitorBrightness WHERE Active=TRUE"))) foreach (var o in q.Get()) using (o) now ??= Convert.ToDouble(o["CurrentBrightness"]) / 100;
            if (now is null || set is null) return now;
            using var m = new ManagementObjectSearcher(scope, new ObjectQuery("SELECT * FROM WmiMonitorBrightnessMethods WHERE Active=TRUE")); foreach (var o in m.Get()) using (var x = (ManagementObject)o) x.InvokeMethod("WmiSetBrightness", [0u, (byte)Math.Round(set.Value * 100)]);
            return set;
        }
        catch (Exception e) when (e is ManagementException or COMException or UnauthorizedAccessException) { return null; }
    }
    private static double? Monitors(double? set)
    {
        double? first = null;
        lock (MonitorInputs.Line) Native.EnumDisplayMonitors(0, 0, (m, _, _, _) =>
        {
            if (!Native.GetNumberOfPhysicalMonitorsFromHMONITOR(m, out var n) || n == 0) return true;
            var a = new Native.PhysicalMonitor[n]; if (!Native.GetPhysicalMonitorsFromHMONITOR(m, n, a)) return true;
            foreach (var p in a) if (Native.GetMonitorBrightness(p.Handle, out var min, out var now, out var max) && max > min) { if (set is { } v) Native.SetMonitorBrightness(p.Handle, (uint)Math.Round(min + v * (max - min))); first ??= set ?? (double)(now - min) / (max - min); }
            Native.DestroyPhysicalMonitors(n, a); return true;
        }, 0);
        return first;
    }
}
