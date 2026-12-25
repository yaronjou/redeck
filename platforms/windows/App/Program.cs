using System.Diagnostics;
using System.IO;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Windows;
using Microsoft.Win32;
using Forms = System.Windows.Forms;

namespace Redeck;

/// <summary>Secrets are encrypted by Windows for this account (DPAPI).</summary>
internal sealed class WindowsStore(string folder) : Store(folder)
{
    protected override byte[] Protect(byte[] b) => ProtectedData.Protect(b, null, DataProtectionScope.CurrentUser);
    protected override byte[] Unprotect(byte[] b) => ProtectedData.Unprotect(b, null, DataProtectionScope.CurrentUser);
}

internal static class Program
{
    private static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Redeck");
    private static Forms.NotifyIcon tray = null!; private static Server server = null!; private static WindowsComputer computer = null!; private static AddPhone? add; private static CalendarWindow? calendar; private static DiscordWindow? discord;

    [STAThread]
    private static int Main(string[] args)
    {
        if (args is ["--claude-hook"]) { Hook.Run(Folder, Console.OpenStandardInput(), Console.OpenStandardOutput()).GetAwaiter().GetResult(); return 0; }
        using var one = new Mutex(true, @"Local\Redeck", out var first); if (!first && args is not ["--check", ..]) return 0;
        var store = new WindowsStore(Folder); var log = Path.Combine(Folder, "log.txt"); File.Delete(log); var gate = new object(); Log.To = s => { lock (gate) try { File.AppendAllText(log, s + Environment.NewLine); } catch (IOException) { } };
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Write(e.ExceptionObject.ToString() ?? "");
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown }; app.DispatcherUnhandledException += (_, e) => { Log.Write(e.Exception); e.Handled = true; };
        if (args is ["--check", ..]) { app.Startup += async (_, _) => { await Check.Run(Folder, show: !args.Contains("quiet")); app.Shutdown(); }; return app.Run(); }
        app.Startup += async (_, _) => await Start(store);
        app.Exit += (_, _) => { if (tray is not null) tray.Visible = false; };
        return app.Run();
    }

    private static async Task Start(Store store)
    {
        using var ico = typeof(Program).Assembly.GetManifestResourceStream("redeck.ico")!;
        tray = new() { Icon = new(ico, Forms.SystemInformation.SmallIconSize), Text = "Redeck", ContextMenuStrip = new() };
        tray.ContextMenuStrip.Opening += (_, e) => { Menu(tray.ContextMenuStrip.Items); e.Cancel = false; }; tray.MouseClick += (_, e) => { if (e.Button == Forms.MouseButtons.Left) ShowAdd(); };
        Menu(tray.ContextMenuStrip.Items);
        computer = new(store, new Screen(), Ring); server = new(computer, store);
        try { await server.Start(); }
        catch (Exception e) when (e is IOException or SocketException) { Log.Write(e); MessageBox.Show($"Another program uses port {server.Port} or {server.Port + 1}. Close it and open Redeck again.", "Redeck"); Application.Current.Shutdown(1); return; }
        computer.Start(); server.Phones.Changed += () => Application.Current.Dispatcher.InvokeAsync(() => add?.Paired(server.Phones.All.LastOrDefault()?.Name));
        tray.Visible = true; if (server.Phones.All.Length == 0) ShowAdd();
    }

    private static void Menu(Forms.ToolStripItemCollection m)
    {
        m.Clear(); if (server is null) { m.Add("Starting…"); return; }
        m.Add("Add Phone…", null, (_, _) => ShowAdd());
        var phones = new Forms.ToolStripMenuItem("Phones") { Enabled = server.Phones.All.Length > 0 };
        foreach (var p in server.Phones.All) { var i = new Forms.ToolStripMenuItem($"{p.Name}, added {DateTimeOffset.FromUnixTimeMilliseconds(p.Since).LocalDateTime:d MMMM}"); i.DropDownItems.Add("Remove", null, (_, _) => server.Phones.Remove(p.Id)); phones.DropDownItems.Add(i); }
        m.Add(phones); m.Add("Edit Pages…", null, (_, _) => EditPages()); m.Add("Calendar…", null, (_, _) => { calendar ??= new(computer.Calendar); calendar.Closed += (_, _) => calendar = null; calendar.Show(); calendar.Activate(); });
        m.Add("Discord…", null, (_, _) => { discord ??= new(computer.Discord); discord.Closed += (_, _) => discord = null; discord.Show(); discord.Activate(); });
        m.Add("Copy Claude Code Hook", null, (_, _) => { Clipboard.SetText(HookText()); tray.ShowBalloonTip(6000, "Copied", "Add it to the hooks in .claude\\settings.json in your user folder. Then permission requests also show on your phone.", Forms.ToolTipIcon.Info); });
        m.Add(new Forms.ToolStripMenuItem("Open at Login", null, (_, _) => AtLogin = !AtLogin) { Checked = AtLogin });
        m.Add(new Forms.ToolStripSeparator()); m.Add("Quit Redeck", null, async (_, _) => { await server.DisposeAsync(); Application.Current.Shutdown(); });
    }
    /// <summary>In a window of its own where Edge is there, otherwise in the browser.</summary>
    private static void EditPages()
    {
        var link = server.EditorLink();
        try { using var p = Process.Start(new ProcessStartInfo("msedge.exe", $"--app={link} --window-size=1320,900") { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { Shell.Open(link); }
    }
    private static void ShowAdd() { if (server is null) return; if (add is null) { add = new(server); add.Closed += (_, _) => { add = null; server.Phones.End(); }; } add.Show(); add.Activate(); }

    private const string Run = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private static bool AtLogin
    {
        get { using var k = Registry.CurrentUser.OpenSubKey(Run); return k?.GetValue("Redeck") is string s && s == $"\"{Environment.ProcessPath}\""; }
        set { using var k = Registry.CurrentUser.CreateSubKey(Run); if (value) k.SetValue("Redeck", $"\"{Environment.ProcessPath}\""); else k.DeleteValue("Redeck", false); }
    }
    private static string HookText() => new System.Text.Json.Nodes.JsonObject { ["PermissionRequest"] = new System.Text.Json.Nodes.JsonArray(new System.Text.Json.Nodes.JsonObject { ["matcher"] = "", ["hooks"] = new System.Text.Json.Nodes.JsonArray(new System.Text.Json.Nodes.JsonObject { ["type"] = "command", ["command"] = $"\"{Environment.ProcessPath!.Replace('\\', '/')}\" --claude-hook", ["timeout"] = 120 }) }) }
        .ToJsonString(new() { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
    private static async void Ring() { for (var i = 0; i < 3; i++) { System.Media.SystemSounds.Exclamation.Play(); await Task.Delay(1200); } }
}
