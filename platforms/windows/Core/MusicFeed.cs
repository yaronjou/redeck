using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>What is playing, with a version. A phone that asks with the version it knows is answered when something changes, or after 20 seconds.</summary>
public sealed class MusicFeed
{
    private readonly object gate = new(); private int version = 1; private JsonObject now = []; private TaskCompletionSource changed = Fresh(); private int waiting;
    private static TaskCompletionSource Fresh() => new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>The song as it is this moment.</summary>
    public Func<JsonObject> Read { get => read; set { read = value; Changed(); } }
    private Func<JsonObject> read = () => [];
    public void Changed() { TaskCompletionSource t; lock (gate) { version++; t = changed; changed = Fresh(); } t.TrySetResult(); }
    public async Task<Reply?> Wait(double? known, CancellationToken cancel)
    {
        Task t; int v; lock (gate) { t = changed.Task; v = version; }
        if (known == v && Interlocked.Increment(ref waiting) <= 20) await Task.WhenAny(t, Task.Delay(TimeSpan.FromSeconds(20), cancel));
        if (known == v) Interlocked.Decrement(ref waiting);
        cancel.ThrowIfCancellationRequested();
        lock (gate) v = version;
        now = read(); return new JsonObject { ["v"] = v, ["music"] = now };
    }
}
