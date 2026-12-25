using System.Diagnostics;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>Claude Code's PermissionRequest hook ("Redeck.exe --claude-hook"): shows the request on the phone and passes on Allow or Deny.
/// It never decides by itself. When Redeck isn't running, no phone shows the deck, the computer is locked, nobody answers in time or
/// anything goes wrong, it writes nothing, and Claude Code asks on the computer as usual. Allow means this one call only.</summary>
public static class Hook
{
    public static async Task Run(string folder, Stream input, Stream output)
    {
        try
        {
            using var m = new MemoryStream(); await input.CopyToAsync(m); var e = JsonRead.Parse(m.ToArray()); var tool = e.Text("tool_name"); var data = e.At("tool_input");
            if (tool is "" or "AskUserQuestion" or "ExitPlanMode") return;   // these need more than yes or no
            var where = JsonRead.Parse(File.ReadAllBytes(Path.Combine(folder, "hook.json")));
            using var http = new HttpClient(new SocketsHttpHandler { UseProxy = false, AllowAutoRedirect = false }) { BaseAddress = new($"http://127.0.0.1:{(int)where.Number("port")!}"), Timeout = TimeSpan.FromSeconds(3) };
            http.DefaultRequestHeaders.Add("X-Redeck-Hook", where.Text("code"));
            var cwd = e.Text("cwd").Replace('\\', '/').Split("/.claude/worktrees/")[0].Split('/', StringSplitOptions.RemoveEmptyEntries);
            var ask = new JsonObject { ["tool"] = tool, ["project"] = string.Join(" / ", cwd.TakeLast(2)), ["note"] = tool is "Bash" or "PowerShell" ? data.Text("description") : "", ["detail"] = Describe(tool, data) };
            var id = (await (await http.PostAsJsonAsync("/local/approval", ask)).Content.ReadFromJsonAsync<JsonObject>()).Text("id"); if (id == "") return;
            // In the desktop app the question is on the computer at the same time. In a terminal it may have to wait for this program.
            var wait = TimeSpan.FromSeconds(Environment.GetEnvironmentVariable("CLAUDE_CODE_ENTRYPOINT") == "claude-desktop" ? 110 : 20);
            for (var t = Stopwatch.StartNew(); t.Elapsed < wait; await Task.Delay(700))
            {
                var a = (await http.GetFromJsonAsync<JsonObject>("/local/approval?id=" + id)).Text("answer");
                if (a is "allow" or "deny")
                {
                    var d = new JsonObject { ["behavior"] = a }; if (a == "deny") d["message"] = "The user denied this from their phone deck.";
                    await output.WriteAsync(JsonSerializer.SerializeToUtf8Bytes(new JsonObject { ["hookSpecificOutput"] = new JsonObject { ["hookEventName"] = "PermissionRequest", ["decision"] = d } })); return;
                }
                if (a != "wait") return;
            }
        }
        catch (Exception) { }   // no answer: Claude Code asks on the computer
    }

    /// <summary>Everything the call would do, in full. The server refuses what is too long to show.</summary>
    public static string Describe(string tool, JsonNode? d) => tool switch
    {
        "Bash" or "PowerShell" => d.Text("command"),
        "Write" => $"{d.Text("file_path")}\n\n{d.Text("content")}",
        "Edit" => $"{d.Text("file_path")}{(d.Yes("replace_all") ? " (every match)" : "")}\n\n- {d.Text("old_string")}\n\n+ {d.Text("new_string")}",
        _ => d?.ToJsonString(new() { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }) ?? ""
    };
}
