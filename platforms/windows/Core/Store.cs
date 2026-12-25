using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>The data folder. Secrets go through <c>protect</c>: on Windows that is DPAPI, so another account or another computer can't read them.</summary>
public class Store
{
    public string Folder { get; }
    private readonly object gate = new();
    public Store(string folder)
    {
        Folder = folder; Directory.CreateDirectory(folder);
        if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(folder, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
    }
    protected virtual byte[] Protect(byte[] b) => b;
    protected virtual byte[] Unprotect(byte[] b) => b;
    private string At(string name) => Path.Combine(Folder, name);

    public byte[]? ReadSecret(string name) { try { return Unprotect(File.ReadAllBytes(At(name + ".bin"))); } catch (Exception e) when (e is IOException or CryptographicException) { return null; } }
    public void WriteSecret(string name, byte[] b) => Write(name + ".bin", Protect(b));
    public JsonObject? ReadJson(string name) { try { return JsonNode.Parse(File.ReadAllBytes(At(name + ".json"))) as JsonObject; } catch (Exception e) when (e is IOException or JsonException) { return null; } }
    public void WriteJson(string name, JsonObject j) => Write(name + ".json", Encoding.UTF8.GetBytes(j.ToJsonString()));
    /// <summary>Changes whenever the file does.</summary>
    public long Version(string name) => File.Exists(At(name + ".json")) ? new DateTimeOffset(File.GetLastWriteTimeUtc(At(name + ".json"))).ToUnixTimeMilliseconds() : 0;

    private void Write(string name, byte[] b)
    {
        lock (gate)
        {
            var tmp = At(name + ".new"); File.WriteAllBytes(tmp, b);
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(tmp, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            File.Move(tmp, At(name), true);   // never half a file
        }
    }
}

/// <summary>The paired phones and the code on the screen. Only a hash of each phone's access code is kept.</summary>
public sealed class Phones
{
    public sealed record Phone(string Id, string Name, string Model, string Hash, long Since);
    private readonly Store store; private readonly object gate = new(); private readonly List<Phone> list; private byte[]? secret, shortSecret; private DateTime until; private int tries;
    public string ComputerId { get; }
    public event Action? Changed;
    /// <summary>The same code for typing: 8 characters, none that look alike. It opens and closes together with the long one.</summary>
    public string Typed { get; private set; } = "";

    public Phones(Store s)
    {
        store = s; var j = s.ReadJson("phones"); ComputerId = (string?)j?["id"] ?? Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8));
        list = (j?["phones"] as JsonArray)?.Deserialize<List<Phone>>() ?? []; Keep();
    }
    private void Keep() => store.WriteJson("phones", new() { ["id"] = ComputerId, ["phones"] = JsonSerializer.SerializeToNode(list) });
    private static byte[] Sha(string s) => SHA256.HashData(Encoding.UTF8.GetBytes(s));
    private static string Code(int bytes) => Convert.ToBase64String(RandomNumberGenerator.GetBytes(bytes)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public Phone[] All { get { lock (gate) return [.. list]; } }
    public bool Open { get { lock (gate) return secret is not null && DateTime.UtcNow < until; } }
    /// <summary>A new code for the screen. It works once and for a short time.</summary>
    public string Begin(double? seconds = null) { lock (gate) { var s = Code(16); secret = Sha(s); Typed = RandomNumberGenerator.GetString("23456789ABCDEFGHJKMNPQRSTUVWXYZ", 8); shortSecret = Sha(Typed); until = DateTime.UtcNow.AddSeconds(seconds ?? Contract.V1.PairSeconds); tries = 0; return s; } }
    public void End() { lock (gate) secret = null; }

    public (string? Token, Phone? Phone, string? Error) Pair(string given, string name, string model)
    {
        (string, Phone, string?) done;
        lock (gate)
        {
            if (!Open) { secret = null; return (null, null, "closed"); }
            if (!CryptographicOperations.FixedTimeEquals(Sha(given), secret) && !CryptographicOperations.FixedTimeEquals(Sha(given), shortSecret)) { if (++tries >= Contract.V1.PairAttempts) secret = null; return (null, null, "wrong-code"); }
            secret = null; var token = Code(32);
            var p = new Phone(Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8)), Cut(name), Cut(model), Convert.ToHexStringLower(Sha(token)), DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            list.Add(p); Keep(); done = (token, p, null);
        }
        Changed?.Invoke(); return done;
    }
    private static string Cut(string s) => new([.. s.Where(c => !char.IsControl(c)).Take(60)]);
    public Phone? Find(string token) { var h = Sha(token); lock (gate) return list.Find(p => CryptographicOperations.FixedTimeEquals(Convert.FromHexString(p.Hash), h)); }
    public void Remove(string id) { lock (gate) { list.RemoveAll(p => p.Id == id); Keep(); } Changed?.Invoke(); }
}
