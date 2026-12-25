using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>"Redeck.exe --check": tries every part that only reads, and writes what works to check.txt. It changes nothing on the computer,
/// and the report holds counts and yes or no, never names, titles or addresses.</summary>
internal static class Check
{
    public static async Task Run(string folder, bool show)
    {
        var report = new StringBuilder($"Redeck check, Windows {Environment.OSVersion.Version}, {(Environment.Is64BitProcess ? "x64" : "x86")}\r\n\r\n");
        async Task Try(string what, Func<Task<string>> work)
        {
            var t = Stopwatch.StartNew(); string r; try { var w = Task.Run(work); r = await Task.WhenAny(w, Task.Delay(20000)) == w ? "ok    " + await w : "SLOW  no answer in 20 seconds"; } catch (Exception e) { r = $"FAIL  {e.GetType().Name} 0x{e.HResult:X8}"; }
            report.AppendLine($"{what,-22}{r}  ({t.ElapsedMilliseconds} ms)");
        }
        static Task<string> S(object? o) => Task.FromResult(o?.ToString() ?? "nothing");
        var apps = new Apps(); var screen = new Screen(); var agenda = new Agenda();
        await Try("Start menu", () => S($"{apps.All().Count} apps, {apps.Extra} of them from elsewhere, {apps.Games} Steam games")); await Try("Icons", () => S($"{apps.All().Keys.Take(12).Count(i => apps.Icon(i) is { Length: > 200 })} of 12"));
        await Try("Volume", () => S(Sound.Volume() is not null)); await Try("Microphone", () => S(Sound.MicMuted() is not null)); await Try("Outputs", () => S(Sound.Outputs()["outputs"]!.AsArray().Count)); await Try("Mixer", () => S($"{new Sound(apps).Mixer()["apps"]!.AsArray().Count} apps with sound"));
        await Try("Music", async () => { var m = new Music(apps); await m.Start(); await Task.Delay(1500); return m.Problem is null ? $"player {(m.Now().Count > 0 ? "found" : "none open")}, cover {(m.Art() is null ? "no" : "yes")}" : "not available"; });
        await Try("Monitor inputs", () => { var l = new MonitorInputs().List(); return S($"{l["monitors"]!.AsArray().Count} answer, {l["silent"]} silent"); });
        await Try("Brightness", () => S(screen.Brightness is not null)); await Try("Dark mode is read", () => S(Screen.Dark)); await Try("Seen as locked", () => S(screen.Locked)); await Try("Load", () => S(new Desktop().Load().Count == 3)); await Try("Battery", () => S(Desktop.Batteries().Count));
        await Try("Classic Outlook", () => S(Type.GetTypeFromProgID("Outlook.Application") is not null ? "installed" : "not installed")); await Try("Calendar", async () => { var c = new CalendarSource(new WindowsStore(folder), agenda); await c.Refresh(); return c.Working ? $"{agenda.Snapshot()["events"]!.AsArray().Count} events" : "not set up"; });
        await Try("Teams windows", () => S(Buttons.Windows("ms-teams").Count)); await Try("Claude windows", () => S(Buttons.Windows("claude").Count)); await Try("Claude Code", () => { var c = new ClaudeCode(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)); return S(c.Installed ? $"{c.Snapshot()["sessions"]!.AsArray().Count} sessions" : "not installed"); });
        await Try("Home address", () => S(Home.Address() is not null));
        await Try("Encrypted server", async () =>
        {
            var d = Directory.CreateTempSubdirectory("redeck-check-");
            try
            {
                await using var s = new Server(new WindowsComputer(new WindowsStore(d.FullName), screen, () => { }), new WindowsStore(d.FullName), 28190, false); await s.Start(); var ca = s.Certificates.Authority;
                using var http = new HttpClient(new SocketsHttpHandler { SslOptions = { RemoteCertificateValidationCallback = (_, c, _, _) => { using var chain = new X509Chain(); chain.ChainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust; chain.ChainPolicy.CustomTrustStore.Add(ca); chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck; return chain.Build(new X509Certificate2(c!)); } } });
                return (await http.GetStringAsync("https://localhost:28190/v1/hello")).Contains("protocol") ? "answers" : "odd answer";
            }
            finally { try { d.Delete(true); } catch (IOException) { } }
        });
        var file = Path.Combine(folder, "check.txt"); await File.WriteAllTextAsync(file, report.ToString()); if (show) { using var p = Process.Start("notepad.exe", $"\"{file}\""); }
    }
}
