using System.IO;
using System.IO.Pipes;
using System.Net.Http;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>The two ways to Discord: its pipe on this computer, and its website for the token.</summary>
internal static class DiscordLink
{
    private static readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(20), MaxResponseContentBufferSize = 1 << 20 };
    public static Discord Make(Store store) => new(store, Open, Token);

    private static async Task<Stream?> Open()
    {
        string[] there; try { there = Directory.GetFiles(@"\\.\pipe\", "discord-ipc-*"); } catch (IOException) { return null; }
        foreach (var name in there.Select(Path.GetFileName).Order())
        {
            var p = new NamedPipeClientStream(".", name!, PipeDirection.InOut, PipeOptions.Asynchronous);
            try { await p.ConnectAsync(500); return p; } catch (Exception e) when (e is IOException or TimeoutException or UnauthorizedAccessException) { p.Dispose(); }
        }
        return null;
    }
    private static async Task<JsonNode?> Token(Dictionary<string, string> form)
    {
        try { using var r = await http.PostAsync("https://discord.com/api/oauth2/token", new FormUrlEncodedContent(form)); return (int)r.StatusCode >= 500 || (int)r.StatusCode == 429 ? null : JsonRead.Parse(await r.Content.ReadAsByteArrayAsync()); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return null; }
    }
}
