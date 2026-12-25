using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;

namespace Redeck;

/// <summary>Volume, microphone, a volume per app, and the sound output.</summary>
internal sealed class Sound(Apps apps)
{
    private static T? With<T>(DataFlow flow, Func<MMDevice, T> use)
    {
        try { using var e = new MMDeviceEnumerator(); if (!e.HasDefaultAudioEndpoint(flow, Role.Multimedia)) return default; using var d = e.GetDefaultAudioEndpoint(flow, Role.Multimedia); return use(d); }
        catch (COMException) { return default; }   // the device was unplugged just now
    }
    public static double? Volume() => With<double?>(DataFlow.Render, d => d.AudioEndpointVolume.Mute ? 0 : d.AudioEndpointVolume.MasterVolumeLevelScalar);
    public static bool SetVolume(double v) => With(DataFlow.Render, d => { d.AudioEndpointVolume.MasterVolumeLevelScalar = (float)Math.Clamp(v, 0, 1); d.AudioEndpointVolume.Mute = v < .005; return true; });
    public static bool? MicMuted() => With<bool?>(DataFlow.Capture, d => d.AudioEndpointVolume.Mute);
    public static bool ToggleMic() => With(DataFlow.Capture, d => { d.AudioEndpointVolume.Mute = !d.AudioEndpointVolume.Mute; return true; });
    public static string? OutputName() => With(DataFlow.Render, d => d.FriendlyName);

    // ---------- a volume per app

    private readonly Dictionary<string, float> before = [];   // the level to go back to after a mute
    private List<(string Id, string Name, string? Exe, List<AudioSessionControl> Parts)> Groups(MMDevice d)
    {
        var all = d.AudioSessionManager.Sessions; var groups = new List<(string, string, string?, List<AudioSessionControl>)>();
        for (var i = 0; i < all.Count; i++)
        {
            var s = all[i]; if (s.State == AudioSessionState.AudioSessionStateExpired) continue;
            string id, name; string? exe = null;
            if (s.IsSystemSoundsSession) { id = "system"; name = "System Sounds"; }
            else try { using var p = Process.GetProcessById((int)s.GetProcessID); exe = p.MainModule?.FileName; id = p.ProcessName.ToLowerInvariant(); name = exe is not null && FileVersionInfo.GetVersionInfo(exe).FileDescription is { Length: > 0 } n ? n : p.ProcessName; }
                catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception or IOException) { continue; }
            var g = groups.FindIndex(x => x.Item1 == id); if (g < 0) groups.Add((id, name, exe, [s])); else groups[g].Item4.Add(s);
        }
        return groups;
    }
    public JsonObject Mixer() => new() { ["ok"] = true, ["apps"] = With(DataFlow.Render, d => new JsonArray([.. Groups(d).Select(g => (JsonNode)new JsonObject { ["id"] = g.Id, ["name"] = g.Name, ["volume"] = g.Parts.Max(s => s.SimpleAudioVolume.Mute ? 0 : s.SimpleAudioVolume.Volume), ["playing"] = g.Parts.Any(s => s.State == AudioSessionState.AudioSessionStateActive), ["path"] = g.Exe is null ? null : apps.Program(g.Exe) })])) ?? new JsonArray() };
    public JsonObject SetMixer(string id, bool mute, double value)
    {
        var done = With(DataFlow.Render, d =>
        {
            var g = Groups(d).Find(x => x.Id == id); if (g.Parts is null) return false;
            var now = g.Parts.Max(s => s.SimpleAudioVolume.Mute ? 0 : s.SimpleAudioVolume.Volume); var to = (float)Math.Clamp(value, 0, 1);
            if (mute) { if (now < .005f) to = before.GetValueOrDefault(id, .5f); else { before[id] = now; to = 0; } }
            foreach (var s in g.Parts) { s.SimpleAudioVolume.Volume = to; s.SimpleAudioVolume.Mute = to < .005f; }
            return true;
        });
        var r = Mixer(); r["ok"] = done; if (!done) r["error"] = "gone"; return r;
    }

    // ---------- outputs

    public static JsonObject Outputs()
    {
        using var e = new MMDeviceEnumerator(); var now = With(DataFlow.Render, d => d.ID); var list = new JsonArray(); var devices = new JsonArray();
        foreach (var d in e.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active)) using (d)
            { list.Add(new JsonObject { ["name"] = d.FriendlyName, ["on"] = d.ID == now }); devices.Add(new JsonObject { ["name"] = d.FriendlyName, ["on"] = d.ID == now, ["detail"] = "", ["sections"] = new JsonArray() }); }
        return new() { ["ok"] = true, ["outputs"] = list, ["devices"] = devices };
    }
    public static JsonObject SetOutput(string? name)
    {
        using var e = new MMDeviceEnumerator(); var all = e.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active).ToList(); var now = With(DataFlow.Render, d => d.ID); var at = all.FindIndex(d => d.ID == now);
        var want = name is null ? all.Count > 1 ? all[(at + 1) % all.Count] : null : all.Find(d => d.FriendlyName == name); if (want is null) return new() { ["ok"] = false, ["error"] = "gone" };
        try { var p = (Native.IPolicyConfig)new Native.PolicyConfig(); foreach (var role in new[] { 0, 1, 2 }) Marshal.ThrowExceptionForHR(p.SetDefaultEndpoint(want.ID, role)); }
        catch (Exception x) when (x is COMException or InvalidCastException or NotImplementedException or ArgumentException) { Log.Write(x); }
        var ok = With(DataFlow.Render, d => d.ID) == want.ID;
        if (!ok) Shell.Open("ms-settings:sound");
        var r = Outputs(); r["ok"] = ok; r["name"] = want.FriendlyName; if (!ok) r["error"] = "settings"; return r;
    }
}

internal static class Shell
{
    /// <summary>Only for addresses this program made itself.</summary>
    public static bool Open(string address) { try { using var p = Process.Start(new ProcessStartInfo(address) { UseShellExecute = true }); return true; } catch (System.ComponentModel.Win32Exception e) { Log.Write(e); return false; } }
}
