using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Windows.Media.Control;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using Manager = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;

namespace Redeck;

/// <summary>What any player tells Windows it is playing (the same source as the media panel over the volume flyout).</summary>
internal sealed class Music(Apps apps)
{
    public MusicFeed Feed { get; } = new();
    private sealed record Song(string App, string AppId, string Title, string Artist, string Album, bool Playing, double Duration, double Position, DateTimeOffset At, byte[]? Art)
    { public string Id => Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes($"{AppId}|{Title}|{Artist}|{Album}|{Art?.Length}")))[..12]; }
    private Manager? manager; private Session? session; private volatile Song? song; private readonly SemaphoreSlim one = new(1, 1);

    /// <summary>Null when it works, otherwise why not.</summary>
    public string? Problem { get; private set; } = "Starting";
    public async Task Start()
    {
        Feed.Read = Now;
        try { manager = await Manager.RequestAsync(); Problem = null; }
        catch (Exception e) when (e is COMException or UnauthorizedAccessException or TypeLoadException or InvalidCastException) { Log.Write(e); Problem = "Windows does not tell what is playing"; return; }
        manager.CurrentSessionChanged += (_, _) => Follow(); Follow();
    }
    private void Follow()
    {
        var s = manager?.GetCurrentSession(); if (session is { } old) { old.MediaPropertiesChanged -= Look; old.PlaybackInfoChanged -= Look; old.TimelinePropertiesChanged -= Time; }
        session = s; if (s is not null) { s.MediaPropertiesChanged += Look; s.PlaybackInfoChanged += Look; s.TimelinePropertiesChanged += Time; }
        _ = Refresh();
    }
    private void Look(Session s, object e) => _ = Refresh();
    private void Time(Session s, object e) { try { if (song is { } x) { var t = s.GetTimelineProperties(); song = x with { Duration = (t.EndTime - t.StartTime).TotalSeconds, Position = (t.Position - t.StartTime).TotalSeconds, At = t.LastUpdatedTime }; } } catch (COMException) { } }

    private async Task Refresh()
    {
        await one.WaitAsync();
        try
        {
            var was = song; var s = session;
            if (s is null) song = null;
            else
            {
                var m = await s.TryGetMediaPropertiesAsync(); var t = s.GetTimelineProperties(); byte[]? art = null;
                if (m.Thumbnail is { } pic) try { using var r = await pic.OpenReadAsync(); if (r.Size is > 0 and < 8 << 20) { using var a = r.AsStreamForRead(); using var b = new MemoryStream(); await a.CopyToAsync(b); art = b.ToArray(); } } catch (Exception e) when (e is COMException or IOException) { }
                var id = s.SourceAppUserModelId ?? "";
                song = new(apps.All().GetValueOrDefault(id) ?? Path.GetFileNameWithoutExtension(id.Split('!')[^1]), id, m.Title ?? "", m.Artist ?? "", m.AlbumTitle ?? "", s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing,
                    (t.EndTime - t.StartTime).TotalSeconds, (t.Position - t.StartTime).TotalSeconds, t.LastUpdatedTime, art);
            }
            if (song?.Id != was?.Id || song?.Playing != was?.Playing) Feed.Changed();
        }
        catch (COMException) { song = null; }   // the player closed meanwhile
        finally { one.Release(); }
    }

    public JsonObject Now()
    {
        if (song is not { } s || s.Title == "") return [];
        var late = s.Playing && s.At.Year > 2000 ? Math.Max(0, (DateTimeOffset.UtcNow - s.At).TotalSeconds) : 0;
        return new() { ["app"] = s.App, ["id"] = s.Id, ["title"] = s.Title, ["artist"] = s.Artist, ["album"] = s.Album, ["playing"] = s.Playing, ["hasArt"] = s.Art is not null, ["duration"] = s.Duration, ["position"] = s.Duration > 0 ? Math.Min(s.Duration, s.Position + late) : s.Position };
    }
    public Reply? Art() => song?.Art is { } a ? new Reply(null, a, a is [0x89, 0x50, ..] ? "image/png" : "image/jpeg") : null;

    public async Task<bool> Act(string cmd)
    {
        if (cmd == "open") return song is { } x && apps.Open(x.AppId);
        if (session is { } s) try { return cmd switch { "playpause" => await s.TryTogglePlayPauseAsync(), "next" => await s.TrySkipNextAsync(), _ => await s.TrySkipPreviousAsync() }; } catch (COMException) { }
        ushort key = cmd switch { "playpause" => 0xB3, "next" => 0xB0, _ => 0xB1 }; Native.Send(Native.Key(key, false), Native.Key(key, true)); return true;   // the keyboard's own media keys, for a player Windows doesn't list
    }
}
