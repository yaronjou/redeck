using System.Buffers.Binary;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>Discord said no: its own number and words.</summary>
public sealed class DiscordRefused(int code, string words) : Exception(words) { public int Code => code; }

/// <summary>One connection to the Discord program on this computer, as its documentation describes: a frame is a kind and a length
/// (4 bytes each, low byte first), then JSON. One question at a time.</summary>
public sealed class DiscordLine(Stream s) : IDisposable
{
    private const int Hi = 0, Frame = 1, Close = 2, Ping = 3, Pong = 4;
    private readonly SemaphoreSlim one = new(1, 1);

    public async Task Hello(string app)
    {
        using var time = new CancellationTokenSource(5000);
        await Write(Hi, new JsonObject { ["v"] = 1, ["client_id"] = app }, time.Token);
        var r = await Read(time.Token); if (r.Text("evt") != "READY") throw Refusal(r.At("data") ?? r);
    }
    public async Task<JsonNode?> Ask(string cmd, JsonObject args, int seconds = 4)
    {
        using var time = new CancellationTokenSource(TimeSpan.FromSeconds(seconds)); await one.WaitAsync(time.Token);
        try
        {
            var mine = Guid.NewGuid().ToString(); await Write(Frame, new JsonObject { ["cmd"] = cmd, ["args"] = args, ["nonce"] = mine }, time.Token);
            while (true)
            {
                var r = await Read(time.Token); if (r.Text("nonce") != mine) continue;   // an event, or the answer to something older
                if (r.Text("evt") == "ERROR") throw Refusal(r.At("data"));
                return r.At("data");
            }
        }
        finally { one.Release(); }
    }
    private static DiscordRefused Refusal(JsonNode? n) => new((int)(n.Number("code") ?? 0), n.Text("message").Cut(200));

    private async Task Write(int kind, JsonNode j, CancellationToken stop)
    {
        var text = Encoding.UTF8.GetBytes(j.ToJsonString()); var b = new byte[8 + text.Length];
        BinaryPrimitives.WriteInt32LittleEndian(b, kind); BinaryPrimitives.WriteInt32LittleEndian(b.AsSpan(4), text.Length); text.CopyTo(b, 8);
        await s.WriteAsync(b, stop); await s.FlushAsync(stop);
    }
    private async Task<JsonNode?> Read(CancellationToken stop)
    {
        var head = new byte[8];
        while (true)
        {
            await s.ReadExactlyAsync(head, stop); var kind = BinaryPrimitives.ReadInt32LittleEndian(head); var size = BinaryPrimitives.ReadInt32LittleEndian(head.AsSpan(4));
            if (size is < 0 or > 16 << 20) throw new IOException("Not a Discord answer");
            var b = new byte[size]; await s.ReadExactlyAsync(b, stop); var j = JsonRead.Parse(b);
            if (kind == Ping) { await Write(Pong, j ?? new JsonObject(), stop); continue; }
            if (kind == Close) throw Refusal(j);
            return j;
        }
    }
    public void Dispose() => s.Dispose();
}

/// <summary>The running Discord call: mute, deafen, move to another voice channel, leave. It uses Discord's own local interface, with an
/// application the user made in Discord's developer page: Discord opens the interface only to an application's own people. It reads the
/// voice channel and its server's voice channels: no messages and no names of people.
/// Discord undoes voice settings of a program that disconnects, so the connection stays open while Redeck runs.</summary>
public sealed class Discord
{
    public const string Redirect = "http://localhost";
    private readonly Store store; private readonly Func<Task<Stream?>> open; private readonly Func<Dictionary<string, string>, Task<JsonNode?>> tokens;
    private readonly SemaphoreSlim gate = new(1, 1);
    private DiscordLine? line; private volatile JsonObject? now; private string app = "", secret = "", access = "", refresh = "", server = "", here = ""; private DateTime until, next; private double since;

    /// <param name="open">Connects to Discord on this computer; null when it does not run.</param>
    /// <param name="tokens">Asks Discord's website for a token; null when it does not answer.</param>
    public Discord(Store store, Func<Task<Stream?>> open, Func<Dictionary<string, string>, Task<JsonNode?>> tokens)
    {
        this.store = store; this.open = open; this.tokens = tokens;
        if (store.ReadSecret("discord") is not { Length: > 0 } b || JsonRead.Parse(b) is not { } j) return;
        app = j.Text("app"); secret = j.Text("secret"); access = j.Text("access"); refresh = j.Text("refresh"); until = DateTimeOffset.FromUnixTimeSeconds((long)(j.Number("until") ?? 0)).UtcDateTime;
    }
    public bool Ready => access != "";
    public string App => app;
    public JsonObject? Now => now?.DeepClone().AsObject();

    public async Task Look()
    {
        if (!Ready || DateTime.UtcNow < next || !await gate.WaitAsync(0)) return;
        try { if (await Connect()) await See(); else next = DateTime.UtcNow.AddSeconds(5); }
        catch (Exception e) when (Broken(e)) { Drop(); next = DateTime.UtcNow.AddSeconds(5); if (e is DiscordRefused r) Log.Write($"Discord: {r.Code} {r.Message}"); }
        finally { gate.Release(); }
    }

    /// <summary>mic, deaf or leave. Answers with the state after it.</summary>
    public Task<JsonObject> Press(string name) => Do(async l =>
    {
        if (now is not { } was) return "no-meeting";
        switch (name)
        {
            // As in Discord itself: turning the microphone on also ends deafened.
            case "mic": await l.Ask("SET_VOICE_SETTINGS", was.Yes("mic") ? new() { ["mute"] = true } : new() { ["mute"] = false, ["deaf"] = false }); return null;
            case "deaf": await l.Ask("SET_VOICE_SETTINGS", new() { ["deaf"] = !was.Yes("deaf") }); return null;
            case "leave": await l.Ask("SELECT_VOICE_CHANNEL", new() { ["channel_id"] = null, ["force"] = true }, 10); return null;
            default: return "unknown-button";
        }
    });
    /// <summary>Force: the user chose this move on the phone just now, and Discord refuses to leave a channel for another one without it.</summary>
    public Task<JsonObject> Move(string id) => Do(async l =>
    {
        if (now is null) return "no-meeting"; if (!(await Voice(l)).Any(c => c.Text("id") == id)) return "no-channel";
        await l.Ask("SELECT_VOICE_CHANNEL", new() { ["channel_id"] = id, ["force"] = true }, 10); return null;
    });
    public async Task<JsonObject> Channels()
    {
        var list = new JsonArray(); var r = await Do(async l => { foreach (var c in await Voice(l)) list.Add(new JsonObject { ["id"] = c.Text("id"), ["name"] = c.Text("name") }); return null; });
        return r.Yes("ok") ? new() { ["ok"] = true, ["now"] = here, ["channels"] = list } : r;
    }
    private async Task<List<JsonNode?>> Voice(DiscordLine l) => server == "" ? [] : (await l.Ask("GET_CHANNELS", new() { ["guild_id"] = server })).List("channels").Where(c => c.Number("type") == 2).ToList();

    private async Task<JsonObject> Do(Func<DiscordLine, Task<string?>> work)
    {
        static JsonObject No(string e) => new() { ["ok"] = false, ["error"] = e };
        if (!Ready || !await gate.WaitAsync(5000)) return No("no-meeting");
        try
        {
            if (!await Connect()) return No("not-open");
            await See(); if (await work(line!) is { } bad) return No(bad);
            await See(); return new() { ["ok"] = true, ["meeting"] = Now };
        }
        catch (DiscordRefused e) { Log.Write($"Discord: {e.Code} {e.Message}"); return No("refused"); }
        catch (Exception e) when (Broken(e)) { Drop(); return No("failed"); }
        finally { gate.Release(); }
    }

    // ---------------------------------------------------------------- inside the gate

    private async Task See()
    {
        var c = await line!.Ask("GET_SELECTED_VOICE_CHANNEL", []); if (c.Text("id") == "") { now = null; server = here = ""; return; }
        var v = await line.Ask("GET_VOICE_SETTINGS", []); var deaf = v.Yes("deaf");
        if (now is null) since = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        here = c.Text("id"); server = c.Text("guild_id"); var has = new JsonArray("deaf", "leave", "mic"); if (server != "") has.Insert(0, "channel");
        now = new() { ["app"] = "Discord", ["since"] = since, ["mic"] = !v.Yes("mute") && !deaf, ["deaf"] = deaf, ["channel"] = c.Text("name").Cut(100), ["has"] = has };
    }
    private async Task<bool> Connect()
    {
        if (line is not null) return true;
        if (until < DateTime.UtcNow.AddHours(12) && !await Renew()) return false;
        if (await open() is not { } s) { now = null; return false; }
        var l = new DiscordLine(s);
        try { await l.Hello(app); await l.Ask("AUTHENTICATE", new() { ["access_token"] = access }); line = l; return true; }
        catch (DiscordRefused) { l.Dispose(); until = default; throw; }   // asks for a new token the next time
        catch { l.Dispose(); throw; }
    }
    private async Task<bool> Renew()
    {
        var j = await tokens(new() { ["client_id"] = app, ["client_secret"] = secret, ["grant_type"] = "refresh_token", ["refresh_token"] = refresh });
        if (j is null) return false;   // no internet: try again later
        if (j.Text("access_token") == "") { Log.Write("Discord: connect it again in Redeck's menu"); access = ""; Save(); return false; }
        Take(j); return true;
    }
    private void Take(JsonNode j) { access = j.Text("access_token"); if (j.Text("refresh_token") is { Length: > 0 } r) refresh = r; until = DateTime.UtcNow.AddSeconds(j.Number("expires_in") ?? 0); Save(); }
    private void Save() => store.WriteSecret("discord", JsonSerializer.SerializeToUtf8Bytes<JsonNode>(new JsonObject { ["app"] = app, ["secret"] = secret, ["access"] = access, ["refresh"] = refresh, ["until"] = new DateTimeOffset(DateTime.SpecifyKind(until, DateTimeKind.Utc)).ToUnixTimeSeconds() }));
    private void Drop() { line?.Dispose(); line = null; now = null; server = here = ""; }
    private static bool Broken(Exception e) => e is IOException or OperationCanceledException or ObjectDisposedException or DiscordRefused or UnauthorizedAccessException or TimeoutException;

    /// <summary>Discord asks the user on this computer. Null when it is connected, otherwise what to do, for the user.</summary>
    public async Task<string?> Use(string id, string key)
    {
        id = id.Trim(); key = key.Trim();
        if (id.Length is < 15 or > 22 || !id.All(char.IsAsciiDigit)) return "The Client ID is a number of about 19 digits.";
        if (key.Length < 20) return "Paste the Client Secret too.";
        await gate.WaitAsync();
        try
        {
            Drop(); if (await open() is not { } s) return "Discord is not open on this computer.";
            using var l = new DiscordLine(s); JsonNode? said;
            try { await l.Hello(id); said = await l.Ask("AUTHORIZE", new() { ["client_id"] = id, ["scopes"] = new JsonArray("rpc") }, 120); }
            catch (DiscordRefused e) when (e.Message.Contains("redirect_uri")) { return $"On Discord’s page, open OAuth2, add {Redirect} under Redirects and choose Save Changes. Then connect again."; }   // what Discord says when none is saved
            catch (DiscordRefused e) { return $"Discord refused: {(e.Message == "" ? "no reason given" : e.Message)}"; }
            catch (Exception e) when (Broken(e)) { return "Discord did not answer. Look for its question and choose Authorize."; }
            var j = await tokens(new() { ["client_id"] = id, ["client_secret"] = key, ["grant_type"] = "authorization_code", ["code"] = said.Text("code"), ["redirect_uri"] = Redirect });
            if (j is null) return "Discord’s website did not answer. Check the internet connection.";
            if (j.Text("access_token") == "") return $"Discord refused: {(j.Text("error_description") is { Length: > 0 } w ? w : j.Text("error"))}. Check the Client Secret and that {Redirect} is under Redirects.";
            app = id; secret = key; refresh = ""; Take(j); next = default; return null;
        }
        catch (Exception e) when (Broken(e)) { return "Discord did not answer. Try again."; }
        finally { gate.Release(); }
    }
}
