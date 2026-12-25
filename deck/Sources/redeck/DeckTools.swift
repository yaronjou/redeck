import Foundation

/// DeckTools (this Mac's own copy of Vorssaint): Redeck asks it for its state and for a few fixed actions over
/// a Unix socket in its private folder. DeckTools itself decides what is allowed.
enum DeckTools {
    private static let path = NSHomeDirectory() + "/Library/Application Support/local.decktools/control.sock"
    private static let lock = NSLock()
    private static var cached: (at: Date, state: [String: Any]?) = (.distantPast, nil)

    /// The state, at most `age` seconds old; nil when DeckTools isn't running. Blocks for a moment: not on the main thread.
    static func state(age: TimeInterval = 1) -> [String: Any]? {
        lock.lock(); let c = cached; lock.unlock()
        if Date().timeIntervalSince(c.at) < age { return c.state }
        return remember(ask(["cmd": "state"])?["state"] as? [String: Any])
    }

    /// Runs one action and returns DeckTools' whole answer.
    static func act(feature: String, action: String, id: String?, value: Double?) -> [String: Any] {
        var r: [String: Any] = ["cmd": "do", "feature": feature, "action": action]
        if let id { r["id"] = id }
        if let value { r["value"] = value }
        guard let answer = ask(r) else { return ["ok": false, "error": "not-running"] }
        if let s = answer["state"] as? [String: Any] { remember(s) }
        return answer
    }

    /// nil when DeckTools can't be reached, otherwise whether Keep Awake is on.
    static var keepAwake: Bool? { (state(age: 1.5)?["keepAwake"] as? [String: Any])?["on"] as? Bool }

    @discardableResult
    private static func remember(_ s: [String: Any]?) -> [String: Any]? { lock.lock(); cached = (Date(), s); lock.unlock(); return s }

    private static func ask(_ request: [String: Any]) -> [String: Any]? {
        var a = sockaddr_un()
        a.sun_family = sa_family_t(AF_UNIX)
        let room = MemoryLayout.size(ofValue: a.sun_path)
        guard path.utf8.count < room else { return nil }
        withUnsafeMutablePointer(to: &a.sun_path) { $0.withMemoryRebound(to: CChar.self, capacity: room) { _ = strlcpy($0, path, room) } }
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        var one: Int32 = 1, limit = timeval(tv_sec: 4, tv_usec: 0)
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
        let up = withUnsafePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
        guard up == 0, var line = try? JSONSerialization.data(withJSONObject: request.merging(["v": 1]) { $1 }) else { return nil }
        line.append(10)
        guard line.withUnsafeBytes({ write(fd, $0.baseAddress!, line.count) }) == line.count else { return nil }
        var data = Data(), chunk = [UInt8](repeating: 0, count: 16384)
        while data.last != 10, data.count < 1 << 20 {
            let n = read(fd, &chunk, chunk.count)
            guard n > 0 else { break }
            data.append(contentsOf: chunk[0..<n])
        }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }
}
