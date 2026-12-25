// The real server with a computer that controls nothing, for protocol/conformance.test.mjs. Commands come on standard input.
using System.Net;
using System.Text.Json.Nodes;
using Redeck;

if (args is ["check"]) return await Checks.Run();
var pc = new Nothing(); var store = new Store(args[0]);
await using var s = new Server(pc, store, int.Parse(args[1]), lan: false);
await s.Start();
File.WriteAllText(Path.Combine(args[0], "ca.pem"), s.Certificates.Authority.ExportCertificatePem());
Console.WriteLine("ready");
while (Console.ReadLine() is { } line)
{
    var w = line.Split(' ');
    switch (w[0])
    {
        case "lock": pc.Locked = true; break;
        case "unlock": pc.Locked = false; break;
        case "from": s.From = _ => IPAddress.Parse(w[1]); break;
        case "editor": Console.WriteLine(s.EditorLink()); continue;
        case "pair": Console.WriteLine(s.Phones.Begin(w.Length > 1 ? double.Parse(w[1]) : null)); continue;
    }
    Console.WriteLine("ok");
}
return 0;

sealed class Nothing : IComputer
{
    public string Name => "Test PC";
    public string Os => "windows";
    public bool Locked { get; set; }
    private readonly FocusTimer timer = new(() => { }); private readonly MusicFeed music = new(); private bool playing;
    public Nothing() => music.Read = () => new() { ["title"] = "Low Tide", ["playing"] = playing };
    public JsonObject Features()
    {
        var f = new JsonObject(); foreach (var n in "apps music volume mixer outputs dark awake display calendar sessions approvals usage timer status".Split(' ')) f[n] = new JsonObject { ["state"] = "on" };
        f["meeting"] = new JsonObject { ["state"] = "broken", ["reason"] = "Teams changed" }; return f;
    }
    public JsonObject State() => new() { ["now"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["zone"] = 0, ["asleep"] = false, ["timer"] = timer.Snapshot(), ["name"] = Name, ["music"] = music.Read(), ["calendar"] = new JsonObject() };
    public JsonObject DefaultLayout() => new() { ["devices"] = new JsonObject() };
    public async Task<Reply?> Act(string route, JsonObject b, CancellationToken cancel) => route switch
    {
        "GET /music" => await music.Wait((double?)b["v"], cancel),
        "POST /media" => Play(),
        "POST /timer" => timer.Act((string)b["do"]!, (double?)b["minutes"]),
        "POST /launch" or "GET /icon" => null,
        "GET /artwork" => new Reply(null, [1], "image/png"),
        _ => Reply.Ok
    };
    private Reply Play() { playing = !playing; music.Changed(); return Reply.Ok; }
}
