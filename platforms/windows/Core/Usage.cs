using System.Text.Json;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>What the Claude work on this computer would have cost through the API: the token counts in Claude Code's own transcripts at
/// Anthropic's list prices. It is a value, not a bill. Each file is read once, later only its new end. Nothing is sent anywhere.</summary>
public sealed class Usage(string home, Store store)
{
    // Dollars per million tokens: input, 5-minute cache write, 1-hour cache write, cache read, output.
    // https://platform.claude.com/docs/en/about-claude/pricing, read on 25 December 2026. The same table as in the Mac program.
    private static readonly (string Model, double[] P)[] Prices =
    [
        ("claude-fable-5-2", [8, 10, 16, 0.2, 40]), ("claude-fable-5-1", [10, 12.5, 20, 0.25, 50]), ("claude-fable-5", [10, 12.5, 20, 1, 50]),
        ("claude-opus-5-6", [4, 5, 8, 0.2, 20]), ("claude-opus-5-5", [4, 5, 8, 0.2, 20]), ("claude-opus-5", [5, 6.25, 10, 0.5, 25]),
        ("claude-opus-4-8", [5, 6.25, 10, 0.5, 25]), ("claude-opus-4-7", [5, 6.25, 10, 0.5, 25]), ("claude-opus-4-6", [5, 6.25, 10, 0.5, 25]), ("claude-opus-4-5", [5, 6.25, 10, 0.5, 25]),
        ("claude-sonnet-5-6", [2, 2.5, 4, 0.1, 10]), ("claude-sonnet-5-5", [2, 2.5, 4, 0.1, 10]), ("claude-sonnet-5", [2, 2.5, 4, 0.2, 10]),
        ("claude-sonnet-4-6", [3, 3.75, 6, 0.3, 15]), ("claude-sonnet-4-5", [3, 3.75, 6, 0.3, 15]),
        ("claude-haiku-5-5", [0.1, 0.125, 0.2, 0.01, 0.5]), ("claude-haiku-4-5", [1, 1.25, 2, 0.1, 5]),
    ];
    private const double WebSearch = 0.01;
    public sealed record Row(long T, string M, long I, long O, long R, long C5, long C1, long W, bool F);
    private Dictionary<string, Row> rows = []; private Dictionary<string, long> files = []; private bool loaded; private int reading; private DateTime readAt, savedAt;
    private volatile string published = "{\"ready\":false}";

    /// <summary>The last result at once; new transcripts are read in the background, at most every 45 seconds.</summary>
    public JsonNode Snapshot()
    {
        if (DateTime.UtcNow - readAt > TimeSpan.FromSeconds(45) && Interlocked.Exchange(ref reading, 1) == 0) _ = Task.Run(() => { try { Refresh(); } catch (Exception e) { Log.Write(e); } finally { readAt = DateTime.UtcNow; Interlocked.Exchange(ref reading, 0); } });
        return JsonNode.Parse(published)!;
    }

    /// <summary>One at a time: Snapshot may be reading in the background.</summary>
    public void Refresh() { lock (gate) ReadNew(); }
    private readonly object gate = new();
    private void ReadNew()
    {
        if (!loaded)
        {
            loaded = true;
            if (store.ReadJson("usage") is { } s && s.Number("v") == 1) try { rows = s["rows"].Deserialize<Dictionary<string, Row>>() ?? []; files = s["files"].Deserialize<Dictionary<string, long>>() ?? []; Publish(); } catch (JsonException) { rows = []; files = []; }
        }
        var root = Path.Combine(home, ".claude", "projects"); if (!Directory.Exists(root)) return;
        var since = DateTime.UtcNow.AddDays(-31); var before = rows.Count; var seen = new Dictionary<string, long>(); var changed = false;
        foreach (var f in new DirectoryInfo(root).EnumerateFiles("*.jsonl", new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true }))
        {
            if (f.LastWriteTimeUtc < since) continue;
            var from = files.GetValueOrDefault(f.FullName); if (f.Length == from) { seen[f.FullName] = from; continue; }
            try { seen[f.FullName] = Read(f.FullName, f.Length < from ? 0 : from); changed = true; } catch (IOException) { seen[f.FullName] = from; }
        }
        files = seen; var oldest = new DateTimeOffset(since).ToUnixTimeSeconds(); rows = rows.Where(r => r.Value.T >= oldest).ToDictionary();
        Publish();
        if (changed && (before == 0 || DateTime.UtcNow - savedAt > TimeSpan.FromMinutes(15))) { savedAt = DateTime.UtcNow; store.WriteJson("usage", new() { ["v"] = 1, ["files"] = JsonSerializer.SerializeToNode(files), ["rows"] = JsonSerializer.SerializeToNode(rows) }); }
    }

    /// <summary>Reads the whole lines after <paramref name="from"/> and answers with where it stopped.</summary>
    private long Read(string path, long from)
    {
        using var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16); s.Seek(from, SeekOrigin.Begin);
        var buffer = new byte[1 << 20]; int have = 0; var at = from;
        while (true)
        {
            if (have == buffer.Length) Array.Resize(ref buffer, buffer.Length * 2);
            var n = s.Read(buffer, have, buffer.Length - have); if (n == 0) return at;
            have += n; var start = 0;
            for (int e; (e = buffer.AsSpan(start, have - start).IndexOf((byte)10)) >= 0; start += e + 1) { var line = buffer.AsSpan(start, e); if (line.IndexOf("\"output_tokens\""u8) >= 0 && line.IndexOf("\"type\":\"assistant\""u8) >= 0) Add(line); }
            at += start; Buffer.BlockCopy(buffer, start, buffer, 0, have -= start);
        }
    }
    private void Add(ReadOnlySpan<byte> line)
    {
        if (JsonRead.Parse(line) is not JsonObject j || j.Text("type") != "assistant" || j.At("message") is not { } m || m.At("usage") is not JsonObject u) return;
        var id = m.Text("id"); var model = m.Text("model"); if (id == "" || model is "" or "<synthetic>" || !DateTimeOffset.TryParse(j.Text("timestamp"), System.Globalization.CultureInfo.InvariantCulture, out var t)) return;
        static long N(JsonNode? d, string k) => (long)(d.Number(k) ?? 0);
        long all = N(u, "cache_creation_input_tokens"), c1 = N(u.At("cache_creation"), "ephemeral_1h_input_tokens"); rows.TryGetValue(id, out var old);
        // An answer is written several times while it grows, and copied into forked sessions: its id counts once.
        var r = new Row(Math.Min(old?.T ?? long.MaxValue, t.ToUnixTimeSeconds()), model, N(u, "input_tokens"), N(u, "output_tokens"), N(u, "cache_read_input_tokens"), Math.Max(0, all - c1), c1, N(u.At("server_tool_use"), "web_search_requests"), u.Text("speed") == "fast");
        if (old is null || old.O <= r.O) rows[id] = r;
    }
    public static double? Cost(Row r)
    {
        var p = Array.Find(Prices, x => r.M == x.Model || r.M.StartsWith(x.Model + "-20")).P; if (p is null) return null;
        var k = r.M.StartsWith("claude-haiku-5-5") && r.I + r.R + r.C5 + r.C1 > 100_000 ? 5 : 1;   // its price for long prompts
        return (r.I * p[0] + r.C5 * p[1] + r.C1 * p[2] + r.R * p[3] + r.O * p[4]) * k / 1e6 * (r.F ? 2 : 1) + r.W * WebSearch;
    }

    private sealed class Sum(int bars) { public double Usd; public long Tokens, Read, Out, Asks, Unknown; public readonly double[] Bars = new double[bars]; public readonly Dictionary<string, (double Usd, long Tokens)> Models = []; }
    /// <summary>Today by the hour, and the last 7 and 30 days (with today) by the day.</summary>
    private void Publish()
    {
        var today = DateTime.Today; var days = Enumerable.Range(0, 30).Select(i => new DateTimeOffset(today.AddDays(i - 29)).ToUnixTimeSeconds()).ToArray(); Sum day = new(24), week = new(7), month = new(30);
        foreach (var r in rows.Values)
        {
            var d = Array.FindLastIndex(days, x => x <= r.T); if (d < 0) continue;
            var usd = Cost(r); var n = r.I + r.O + r.R + r.C5 + r.C1;
            void Put(Sum s, int bar) { s.Usd += usd ?? 0; s.Tokens += n; s.Read += r.R; s.Out += r.O; s.Asks++; if (usd is null) s.Unknown += n; s.Bars[Math.Clamp(bar, 0, s.Bars.Length - 1)] += usd ?? 0; var m = s.Models.GetValueOrDefault(r.M); s.Models[r.M] = (m.Usd + (usd ?? 0), m.Tokens + n); }
            Put(month, d); if (d >= 23) Put(week, d - 23); if (d == 29) Put(day, DateTimeOffset.FromUnixTimeSeconds(r.T).LocalDateTime.Hour);
        }
        static JsonObject Out(Sum s) => new() { ["usd"] = s.Usd, ["tokens"] = s.Tokens, ["cached"] = s.Read, ["written"] = s.Out, ["answers"] = s.Asks, ["unknown"] = s.Unknown, ["bars"] = new JsonArray([.. s.Bars.Select(b => (JsonNode)Math.Round(b, 2))]),
            ["models"] = new JsonArray([.. s.Models.OrderByDescending(m => m.Value.Usd).Select(m => (JsonNode)new JsonObject { ["model"] = m.Key, ["usd"] = m.Value.Usd, ["tokens"] = m.Value.Tokens })]) };
        published = new JsonObject { ["ready"] = rows.Count > 0, ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["day"] = Out(day), ["week"] = Out(week), ["month"] = Out(month), ["days"] = new JsonArray([.. days.Select(d => (JsonNode)(d * 1000))]) }.ToJsonString();
    }
}
