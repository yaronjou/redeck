using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Windows;

namespace Redeck;

/// <summary>Finds a newer Redeck.exe and puts it in the place of this one. The new file is checked and has to start before this one closes;
/// then it copies itself over this one, which can't be done while this one runs. Settings are in another folder and stay.</summary>
/// <param name="folder">For the automatic test: take the new version from here.</param>
internal sealed class Updater(string? folder)
{
    /// <summary>The releases page of the public repository with the updates, like https://github.com/owner/redeck-downloads/releases.
    /// Empty: Redeck never looks for updates and its menu doesn't offer it.</summary>
    private static readonly string Home = "";
    public bool Can => folder is not null || Home != "";
    private static readonly HttpClient web = new() { Timeout = TimeSpan.FromMinutes(15), DefaultRequestHeaders = { { "User-Agent", "Redeck" } } };
    public static Version Mine => typeof(Updater).Assembly.GetName().Version!;
    public static string Show(Version v) => $"{v.Major}.{v.Minor}.{v.Build}";
    private static string Exe => Environment.ProcessPath!;
    private static string Fresh(string exe) => Path.Combine(Path.GetDirectoryName(exe)!, "Redeck.new.exe");
    public NewVersion? Found { get; private set; }
    public bool Busy { get; private set; }

    /// <summary>False when the page with the versions could not be read.</summary>
    public async Task<bool> Look()
    {
        if (!Can) return false;
        try
        {
            var b = folder is null ? await web.GetByteArrayAsync(Home + "/latest/download/version.json") : await File.ReadAllBytesAsync(Path.Combine(folder, "version.json"));
            Found = NewVersion.Read(JsonRead.Parse(b), Mine); return true;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException) { Log.Write("Update: " + e.Message); return false; }
    }

    /// <summary>Null when the new version is about to take over: then this one has to close. Otherwise what went wrong.</summary>
    public async Task<string?> Install()
    {
        if (Found is not { } n || Busy) return "There is no newer version."; Busy = true; var file = Fresh(Exe);
        try
        {
            await using (var source = folder is null ? await web.GetStreamAsync($"{Home}/download/v{Show(n.Number)}/Redeck.exe") : File.OpenRead(Path.Combine(folder, "Redeck.exe")))
                if (!await n.Save(source, file, CancellationToken.None)) return "The download was damaged. Try again later.";
            using (var p = Process.Start(new ProcessStartInfo(file, "--starts") { UseShellExecute = false })!)
            {
                using var time = new CancellationTokenSource(TimeSpan.FromMinutes(2)); try { await p.WaitForExitAsync(time.Token); } catch (OperationCanceledException) { p.Kill(); }
                if (!p.HasExited || p.ExitCode != 0) { File.Delete(file); return "The new version does not start on this computer."; }
            }
            using var next = Process.Start(new ProcessStartInfo(file) { UseShellExecute = false, ArgumentList = { "--replace", Exe } }); return null;
        }
        catch (UnauthorizedAccessException) { return "Redeck can't change its own folder. Move Redeck.exe to a folder of yours, such as Documents."; }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException or System.ComponentModel.Win32Exception) { Log.Write(e); return "The download did not work. Try again later."; }
        finally { Busy = false; }
    }

    /// <summary>In the new file, once the old one has closed.</summary>
    public static void Replace(string old)
    {
        var part = old + ".part";
        for (var t = Stopwatch.StartNew(); ; Thread.Sleep(500))
            try { File.Copy(Exe, part, true); File.Move(part, old, true); break; }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { if (t.Elapsed.TotalSeconds > 30) { Log.Write(e); break; } }   // then the old one opens again
        using var p = Process.Start(new ProcessStartInfo(old) { UseShellExecute = false, ArgumentList = { "--updated", Show(Mine) } });
    }

    /// <summary>In the replaced file: the downloaded copy is not needed any more.</summary>
    public static async Task Tidy()
    {
        for (var i = 0; i < 20; i++)
        {
            try { File.Delete(Fresh(Exe)); File.Delete(Exe + ".part"); return; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            await Task.Delay(1000);
        }
    }
}
