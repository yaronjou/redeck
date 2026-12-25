using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Connections;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Logging;

namespace Redeck;

/// <summary>Serves the page and answers its requests, on the home network only.
/// Port = encrypted: everything. Port + 1 = not encrypted: the setup page and the certificate; to this computer itself also Claude Code's hook.</summary>
public sealed partial class Server : IAsyncDisposable
{
    public Phones Phones { get; }
    public Certificates Certificates { get; }
    public Approvals Approvals { get; } = new();
    public int Port { get; }
    /// <summary>For the hook on this computer. It lies in the data folder, which other accounts can't open.</summary>
    public string HookCode { get; }
    private readonly IComputer pc; private readonly Store store; private readonly WebApplication app; private long phoneSeen;
    /// <summary>For the page editor on this computer: new with every start, and good only from this computer itself.</summary>
    private readonly string editor = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, JsonObject> clients = new();
    public string EditorLink() => $"http://localhost:{Port + 1}/studio#k={editor}";
    private bool IsEditor(HttpContext c, string? token) => token is not null && c.Connection.LocalPort == Port + 1 && From(c.Connection) is { } a && IPAddress.IsLoopback(a)
        && System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(System.Text.Encoding.UTF8.GetBytes(token), System.Text.Encoding.UTF8.GetBytes(editor));
    /// <summary>For tests: pretends the caller has another address.</summary>
    public Func<ConnectionInfo, IPAddress?> From = c => c.RemoteIpAddress;

    private static readonly Dictionary<string, string> Pages = new()
    {
        ["/"] = "index.html", ["/setup"] = "setup.html", ["/index.html"] = "index.html", ["/setup.js"] = "setup.js", ["/studio"] = "studio.html", ["/deck.js"] = "deck.js", ["/deck.css"] = "deck.css", ["/phone.css"] = "phone.css", ["/glyphs.js"] = "glyphs.js",
        ["/client.js"] = "client.js", ["/start.js"] = "start.js", ["/manifest.json"] = "manifest.json", ["/icon.svg"] = "icon.svg", ["/icon.png"] = "icon.png"
    };
    private static readonly Dictionary<string, string> Types = new() { [".html"] = "text/html; charset=utf-8", [".js"] = "text/javascript; charset=utf-8", [".css"] = "text/css; charset=utf-8", [".svg"] = "image/svg+xml", [".png"] = "image/png", [".json"] = "application/manifest+json" };

    public Server(IComputer pc, Store store, int port = 8190, bool lan = true)
    {
        this.pc = pc; this.store = store; Port = port; Phones = new(store); Certificates = new(store, lan ? Home.Names() : []);
        var code = store.ReadJson("hook"); HookCode = (string?)code?["code"] ?? Convert.ToHexStringLower(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24));
        store.WriteJson("hook", new() { ["port"] = port + 1, ["code"] = HookCode });

        var b = WebApplication.CreateEmptyBuilder(new() { ApplicationName = "Redeck" });
        b.Logging.SetMinimumLevel(LogLevel.None);
        b.WebHost.UseKestrelCore().UseKestrelHttpsConfiguration().ConfigureKestrel(k =>
        {
            k.AddServerHeader = false; k.Limits.MaxRequestBodySize = Contract.V1.BodyBytes; k.Limits.MaxConcurrentConnections = 100; k.Limits.MaxRequestHeadersTotalSize = 16384; k.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(10);
            var on = lan ? IPAddress.Any : IPAddress.Loopback;   // IPv4 only: home routers give every device a public IPv6 address
            k.Listen(on, port, o => { o.Use(HomeOnly); o.UseHttps(h => { h.ServerCertificateSelector = (_, _) => Certificates.Server; h.SslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13; }); });
            k.Listen(on, port + 1, o => o.Use(HomeOnly));
        });
        app = b.Build(); app.Run(Handle);
        if (lan) NetworkChange.NetworkAddressChanged += Moved;
    }
    private static ConnectionDelegate HomeOnly(ConnectionDelegate next) => c => Home.IsHome((c.RemoteEndPoint as IPEndPoint)?.Address) ? next(c) : Drop(c);
    private static Task Drop(ConnectionContext c) { c.Abort(); return Task.CompletedTask; }
    private void Moved(object? s, EventArgs e) { try { Certificates.Update(Home.Names()); } catch (NetworkInformationException) { } }

    public Task Start() => app.StartAsync();
    public async ValueTask DisposeAsync() { NetworkChange.NetworkAddressChanged -= Moved; using var soon = new CancellationTokenSource(1000); await app.StopAsync(soon.Token); await app.DisposeAsync(); }

    /// <summary>What the QR code holds. The secret is after #, so it is not sent before the connection is encrypted.</summary>
    public string Link(string? host = null) => $"http://{host ?? Home.Address()?.ToString() ?? "localhost"}:{Port + 1}/setup#pair={Phones.Begin()}";
    /// <summary>Whether a phone showed the deck in the last seconds.</summary>
    public bool PhoneWatching => Environment.TickCount64 - Interlocked.Read(ref phoneSeen) < 8000 && phoneSeen > 0;

    // ---------------------------------------------------------------- requests

    private async Task Handle(HttpContext c)
    {
        try { if (c.Connection.LocalPort == Port + 1 || !c.Request.IsHttps) await Plain(c); else if (!await Page(c)) await Api(c); }
        catch (OperationCanceledException) { }
        catch (BadHttpRequestException e) { if (!c.Response.HasStarted) await Fail(c, e.StatusCode, e.StatusCode == 413 ? "too-large" : "bad-request", "The request is not valid"); }
        catch (Exception e) { Log.Write(e); if (!c.Response.HasStarted) await Fail(c, 500, "error", "Something went wrong"); }
    }

    private async Task Plain(HttpContext c)
    {
        var p = c.Request.Path.Value ?? "/"; var here = From(c.Connection) is { } a && IPAddress.IsLoopback(a);
        if (!OwnName(c.Request.Host)) await Fail(c, 403, "name", "Unknown name");
        else if (p == "/redeck.mobileconfig") await Send(c, 200, Certificates.AppleProfile(), "application/x-apple-aspen-config");
        else if (p == "/redeck.crt") await Send(c, 200, Certificates.Authority.RawData, "application/x-x509-ca-cert");
        else if (here && p == "/local/approval") await Hook(c);
        else if (here || p is "/setup" or "/setup.js" or "/phone.css") { if (!await Page(c)) await Api(c); }
        else if (p == "/") c.Response.Redirect("/setup");
        else await Fail(c, 403, "encrypted-only", "Use the encrypted address");
    }

    /// <summary>The page's own files. They hold no data, so they need no code.</summary>
    private static async Task<bool> Page(HttpContext c)
    {
        if (c.Request.Method != "GET" || !Pages.TryGetValue(c.Request.Path.Value ?? "", out var f) || Files.Read("web/" + f) is not { } data) return false;
        await Send(c, 200, data, Types[Path.GetExtension(f)]); return true;
    }

    private async Task Api(HttpContext c)
    {
        var q = c.Request; var v1 = Contract.V1; var path = q.Path.Value ?? "";
        var route = Array.Find(v1.Routes, r => r.Path == path && r.Method == q.Method);
        if (!OwnName(q.Host)) { await Fail(c, 403, "name", "Unknown name"); return; }
        if (q.Headers.Origin.Count > 0 && q.Headers.Origin.ToString() != $"{q.Scheme}://{q.Host}") { await Fail(c, 403, "browser", "Other pages cannot use this service"); return; }
        if (route is null) { await (v1.Routes.Any(r => r.Path == path) ? Fail(c, 405, "method", "Wrong method") : Fail(c, 404, "not-found", "No such address")); return; }
        var token = Bearer().Match(q.Headers.Authorization.ToString()) is { Success: true } m ? m.Groups[1].Value : null;
        // Pictures in a page can't carry the header, so for them alone the cookie counts, or the code in the address: a browser gives the page no cookie inside the Mac's deck.
        if (token is null && route.Key is "GET /icon" or "GET /artwork") token = q.Query["k"].ToString() is { Length: 43 } given ? given : q.Cookies["redeck"] is { Length: 43 } cookie ? cookie : null;
        var phone = token is null ? null : Phones.Find(token);
        var editing = IsEditor(c, token);
        if (!route.Open && phone is null && !editing) { await Fail(c, 401, "unpaired", "Pair this phone first"); return; }

        JsonObject body = [];
        if (route.Method is "POST" or "PUT")
        {
            using var m2 = new MemoryStream(); await q.Body.CopyToAsync(m2, c.RequestAborted);   // the server stops it at the size limit
            if (m2.Length > 0) try { if (JsonNode.Parse(m2.ToArray(), null, new() { MaxDepth = 32 }) is JsonObject o) { _ = o.Count; body = o; } else { await Fail(c, 400, "bad-request", "Check \"body\""); return; } }
                catch (Exception e) when (e is JsonException or ArgumentException) { await Fail(c, 400, "bad-request", "Check \"body\""); return; }
            if (Contract.Wrong(route.Body, body) is { } bad) { await Fail(c, 400, "bad-request", $"Check \"{bad}\""); return; }
        }
        else if (route.Query is not null)
        {
            foreach (var (name, rule) in route.Query) if (q.Query.TryGetValue(name, out var s))
                body[name] = ((string)rule!).StartsWith("number") ? double.TryParse(s, System.Globalization.CultureInfo.InvariantCulture, out var n) && double.IsFinite(n) ? n : s.ToString() : s.ToString();
            if (Contract.Wrong(route.Query, body) is { } bad) { await Fail(c, 400, "bad-request", $"Check \"{bad}\""); return; }
        }

        switch (route.Key)
        {
            case "GET /hello": await Json(c, new JsonObject { ["protocol"] = Versions(), ["id"] = Phones.ComputerId, ["pairing"] = Phones.Open }); return;
            case "POST /pair":
                var (code, made, error) = Phones.Pair((string)body["secret"]!, (string)body["name"]!, (string?)body["model"] ?? "");
                if (error is not null) { await Fail(c, 403, error, error == "closed" ? "Choose Add Phone on the computer" : "The code does not match"); return; }
                Cookie(c, code!); await Json(c, new JsonObject { ["token"] = code, ["phone"] = made!.Id, ["host"] = new JsonObject { ["id"] = Phones.ComputerId, ["name"] = pc.Name, ["os"] = pc.Os } }); return;
        }
        var command = route.Feature == "by-command" ? (string)body["cmd"]! : null; var locked = pc.Locked;
        if (locked && !route.Always && !(command is not null && route.WhenLocked.Contains(command))) { await Fail(c, 423, "locked", "The computer is locked"); return; }
        var feature = command is null ? route.Feature : v1.Commands[command];
        if (feature is not null && (string?)pc.Features()[feature]?["state"] != "on") { await Fail(c, 404, "no-feature", $"This computer has no \"{feature}\""); return; }

        switch (route.Key)
        {
            case "DELETE /pair": if (phone is not null) Phones.Remove(phone.Id); await Json(c, Reply.Ok.Json!); return;
            case "GET /info": Cookie(c, token!); await Json(c, new JsonObject { ["protocol"] = Versions(), ["host"] = new JsonObject { ["id"] = Phones.ComputerId, ["name"] = pc.Name, ["os"] = pc.Os, ["version"] = typeof(Server).Assembly.GetName().Version?.ToString(3) }, ["features"] = pc.Features() }); return;
            case "GET /state":
                if (!editing) Interlocked.Exchange(ref phoneSeen, Environment.TickCount64);
                if (body.Text("dev") is "phone" or "tablet") clients[body.Text("dev")] = new() { ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["page"] = body.Number("page") ?? 0, ["w"] = body.Number("w") ?? 0, ["h"] = body.Number("h") ?? 0 };
                var s = pc.State(); s["layout"] = store.Version("layout"); s["locked"] = locked; s["approvals"] = Approvals.Waiting();
                if (locked || pc.Locked) { s["locked"] = true; foreach (var k in s.Select(x => x.Key).Where(k => !v1.LockedState.Contains(k)).ToArray()) s.Remove(k); }
                await Json(c, s); return;
            case "GET /clients": await Json(c, new JsonObject(clients.Select(x => KeyValuePair.Create(x.Key, (JsonNode?)x.Value.DeepClone())))); return;
            case "GET /layout": await Json(c, store.ReadJson("layout") ?? pc.DefaultLayout()); return;
            case "PUT /layout": store.WriteJson("layout", body); await Json(c, new JsonObject { ["ok"] = true, ["version"] = store.Version("layout") }); return;
            case "POST /approval": await Json(c, new JsonObject { ["ok"] = Approvals.Answer((string)body["id"]!, (bool)body["ok"]!) }); return;
        }
        var r = await pc.Act(route.Key, body, c.RequestAborted);
        if (r is null) await Fail(c, 404, "gone", "It is not there any more");
        else if (r.Bytes is not null) await Send(c, 200, r.Bytes, r.Type);
        else await Json(c, r.Json!);
    }

    /// <summary>Claude Code's hook, from this computer only.</summary>
    private async Task Hook(HttpContext c)
    {
        var given = c.Request.Headers["X-Redeck-Hook"].ToString();
        if (c.Request.Headers.Origin.Count > 0 || !System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(System.Text.Encoding.UTF8.GetBytes(given), System.Text.Encoding.UTF8.GetBytes(HookCode))) { await Fail(c, 403, "hook", "Not allowed"); return; }
        if (c.Request.Method == "GET") { await Json(c, new JsonObject { ["answer"] = Approvals.Poll(c.Request.Query["id"].ToString()) }); return; }
        using var m = new MemoryStream(); await c.Request.Body.CopyToAsync(m, c.RequestAborted);
        // Nobody could answer when no phone shows the deck or the computer is locked: Claude Code asks here at once.
        var id = PhoneWatching && !pc.Locked && JsonNode.Parse(m.ToArray()) is JsonObject j ? Approvals.Add(j) : null;
        await Json(c, new JsonObject { ["id"] = id });
    }

    // ---------------------------------------------------------------- answers

    private static JsonObject Versions() => new() { ["min"] = 1, ["max"] = Contract.V1.Version };
    private static void Cookie(HttpContext c, string code) => c.Response.Cookies.Append("redeck", code, new() { Path = "/v1/", HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = c.Request.IsHttps, MaxAge = TimeSpan.FromDays(400) });
    private static Task Json(HttpContext c, JsonNode j) => Send(c, 200, JsonSerializer.SerializeToUtf8Bytes(j), "application/json");
    private static Task Fail(HttpContext c, int status, string code, string message) => Send(c, status, JsonSerializer.SerializeToUtf8Bytes(new JsonObject { ["error"] = new JsonObject { ["code"] = code, ["message"] = message } }), "application/json");
    private static async Task Send(HttpContext c, int status, byte[] data, string type)
    {
        var r = c.Response; r.StatusCode = status; r.ContentType = type; r.ContentLength = data.Length; r.Headers.CacheControl = "no-store"; r.Headers.XContentTypeOptions = "nosniff";
        await r.Body.WriteAsync(data, c.RequestAborted);
    }
    /// <summary>A page elsewhere could point its own name at this computer; only this computer's kinds of names are answered.</summary>
    private static bool OwnName(HostString h) => h.Host == "localhost" || LocalName().IsMatch(h.Host) || Home.IsPlainIPv4(h.Host) && Home.IsHome(IPAddress.Parse(h.Host));

    [GeneratedRegex(@"^Bearer ([\w-]{43})$", RegexOptions.ECMAScript)] private static partial Regex Bearer();
    [GeneratedRegex(@"^[a-z0-9-]{1,63}\.local$", RegexOptions.IgnoreCase)] private static partial Regex LocalName();
}

/// <summary>Which addresses are the home network, and which of them are ours.</summary>
public static class Home
{
    public static bool IsPlainIPv4(string s) => s.Split('.') is { Length: 4 } p && p.All(x => x.Length is > 0 and < 4 && x.All(char.IsAsciiDigit) && int.Parse(x) < 256);
    public static bool IsHome(IPAddress? a)
    {
        if (a is null) return false;
        if (a.IsIPv4MappedToIPv6) a = a.MapToIPv4();
        if (a.AddressFamily != AddressFamily.InterNetwork) return IPAddress.IsLoopback(a) || a.IsIPv6LinkLocal || a.IsIPv6UniqueLocal;
        var b = a.GetAddressBytes(); return b[0] is 127 or 10 || b[0] == 172 && b[1] is >= 16 and <= 31 || b[0] == 192 && b[1] == 168 || b[0] == 169 && b[1] == 254;
    }
    private static IEnumerable<IPAddress> Mine() => NetworkInterface.GetAllNetworkInterfaces()
        .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType is not (NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel or NetworkInterfaceType.Ppp))
        .Select(n => n.GetIPProperties()).OrderByDescending(p => p.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any)))   // the real network before virtual ones
        .SelectMany(p => p.UnicastAddresses).Select(u => u.Address).Where(a => a.AddressFamily == AddressFamily.InterNetwork && IsHome(a) && !IPAddress.IsLoopback(a));
    public static IPAddress? Address() => Mine().FirstOrDefault();
    public static IEnumerable<string> Names() { var h = Dns.GetHostName().Split('.')[0]; return [.. Mine().Select(a => a.ToString()), .. h.Length is > 0 and < 64 && h.All(c => char.IsAsciiLetterOrDigit(c) || c == '-') ? new[] { h.ToLowerInvariant() + ".local" } : []]; }
}

public static class Log
{
    public static Action<string> To = Console.Error.WriteLine;
    public static void Write(Exception e) => To($"{DateTime.Now:s} {e}");
    public static void Write(string s) => To($"{DateTime.Now:s} {s}");
}
