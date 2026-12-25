import Foundation

/// What the Claude work on this Mac would have cost through the API: read from the token counts in Claude Code's own transcripts,
/// at Anthropic's list prices. It is a value, not a bill: a plan pays a fixed price. Nothing is sent anywhere.
///
/// The transcripts are gigabytes, so each file is read once and later only its new end. The counts of the last 31 days are kept in
/// ~/.redeck/usage.json: numbers and model names only.
final class Usage {
    /// Dollars per million tokens: input, 5-minute cache write, 1-hour cache write, cache read, output.
    /// https://platform.claude.com/docs/en/about-claude/pricing, read on 25 December 2026.
    private static let prices: [(model: String, p: [Double])] = [
        ("claude-fable-5-2", [8, 10, 16, 0.2, 40]), ("claude-fable-5-1", [10, 12.5, 20, 0.25, 50]), ("claude-fable-5", [10, 12.5, 20, 1, 50]),
        ("claude-opus-5-6", [4, 5, 8, 0.2, 20]), ("claude-opus-5-5", [4, 5, 8, 0.2, 20]), ("claude-opus-5", [5, 6.25, 10, 0.5, 25]),
        ("claude-opus-4-8", [5, 6.25, 10, 0.5, 25]), ("claude-opus-4-7", [5, 6.25, 10, 0.5, 25]), ("claude-opus-4-6", [5, 6.25, 10, 0.5, 25]), ("claude-opus-4-5", [5, 6.25, 10, 0.5, 25]),
        ("claude-sonnet-5-6", [2, 2.5, 4, 0.1, 10]), ("claude-sonnet-5-5", [2, 2.5, 4, 0.1, 10]), ("claude-sonnet-5", [2, 2.5, 4, 0.2, 10]),
        ("claude-sonnet-4-6", [3, 3.75, 6, 0.3, 15]), ("claude-sonnet-4-5", [3, 3.75, 6, 0.3, 15]),
        ("claude-haiku-5-5", [0.1, 0.125, 0.2, 0.01, 0.5]), ("claude-haiku-4-5", [1, 1.25, 2, 0.1, 5]),
    ]
    private static let webSearch = 0.01

    private struct Row: Codable { var t: Int, m: Int, i: Int, o: Int, r: Int, c5: Int, c1: Int, w: Int, f: Bool }   // one answer of a model
    private struct Store: Codable { var v = 1, models: [String] = [], files: [String: Int] = [:], rows: [String: Row] = [:] }

    private let queue = DispatchQueue(label: "usage", qos: .utility)
    private let lock = NSLock()
    private var store = Store(), loaded = false, reading = false, readAt = Date.distantPast, savedAt = Date.distantPast
    private var published: [String: Any] = ["ready": false]   // guarded by lock
    private let file = NSHomeDirectory() + "/.redeck/usage.json"
    private let root: String

    init(root: String = NSHomeDirectory() + "/.claude/projects") { self.root = root }

    /// The last result at once; new transcripts are read in the background, at most every 45 seconds.
    func snapshot() -> [String: Any] {
        lock.lock(); defer { lock.unlock() }
        if !reading, Date().timeIntervalSince(readAt) > 45 { reading = true; queue.async { self.refresh() } }
        return published
    }

    func refresh() {
        if !loaded {
            loaded = true
            if let d = FileManager.default.contents(atPath: file), let s = try? JSONDecoder().decode(Store.self, from: d), s.v == 1 { store = s; publish() }
        }
        let since = Date().addingTimeInterval(-31 * 86400), before = store.rows.count
        var seen = Set<String>(), changed = false
        if let e = FileManager.default.enumerator(at: URL(fileURLWithPath: root), includingPropertiesForKeys: [.contentModificationDateKey, .fileSizeKey]) {
            for case let u as URL in e where u.pathExtension == "jsonl" {
                guard let v = try? u.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey]), let size = v.fileSize, let at = v.contentModificationDate, at > since else { continue }
                seen.insert(u.path)
                let from = store.files[u.path] ?? 0
                if size == from { continue }
                autoreleasepool { store.files[u.path] = read(u, from: size < from ? 0 : from) }
                changed = true
            }
        }
        store.files = store.files.filter { seen.contains($0.key) }
        let oldest = Int(since.timeIntervalSince1970)
        store.rows = store.rows.filter { $0.value.t >= oldest }
        publish()
        if changed, before == 0 || Date().timeIntervalSince(savedAt) > 900 {
            savedAt = Date()
            if let d = try? JSONEncoder().encode(store) {
                try? d.write(to: URL(fileURLWithPath: file), options: .atomic)
                try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file)
            }
        }
        lock.lock(); reading = false; readAt = Date(); lock.unlock()
    }

    /// Reads the whole lines after `from` and answers with where it stopped. Only lines with token counts are decoded.
    private func read(_ url: URL, from: Int) -> Int {
        guard let data = try? Data(contentsOf: url, options: .alwaysMapped), data.count > from else { return from }
        return data.withUnsafeBytes { (buf: UnsafeRawBufferPointer) -> Int in
            let base = buf.baseAddress!, count = buf.count
            guard var last = (from..<count).last(where: { base.load(fromByteOffset: $0, as: UInt8.self) == 10 }) else { return from }
            last += 1
            var at = from
            while at < last, let hit = memmem(base + at, last - at, "\"output_tokens\"", 15) {
                let h = base.distance(to: UnsafeRawPointer(hit))
                var s = h; while s > at, base.load(fromByteOffset: s - 1, as: UInt8.self) != 10 { s -= 1 }
                let e = memchr(base + h, 10, last - h).map { base.distance(to: UnsafeRawPointer($0)) } ?? last
                if memmem(base + s, e - s, "\"type\":\"assistant\"", 18) != nil { autoreleasepool { add(Data(bytes: base + s, count: e - s)) } }
                at = e + 1
            }
            return last
        }
    }

    private func add(_ line: Data) {
        guard let j = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any], j["type"] as? String == "assistant",
              let m = j["message"] as? [String: Any], let u = m["usage"] as? [String: Any], let id = m["id"] as? String,
              let model = m["model"] as? String, model != "<synthetic>", let t = Self.seconds(j["timestamp"] as? String ?? "") else { return }
        func n(_ d: [String: Any]?, _ k: String) -> Int { (d?[k] as? NSNumber)?.intValue ?? 0 }
        let c = u["cache_creation"] as? [String: Any], all = n(u, "cache_creation_input_tokens"), c1 = n(c, "ephemeral_1h_input_tokens")
        let mi = store.models.firstIndex(of: model) ?? { store.models.append(model); return store.models.count - 1 }()
        // An answer is written several times while it grows, and copied into forked sessions: its id counts once.
        let row = Row(t: store.rows[id].map { min($0.t, t) } ?? t, m: mi, i: n(u, "input_tokens"), o: n(u, "output_tokens"), r: n(u, "cache_read_input_tokens"), c5: max(0, all - c1), c1: c1,
                      w: n(u["server_tool_use"] as? [String: Any], "web_search_requests"), f: u["speed"] as? String == "fast")
        if let old = store.rows[id], old.o > row.o { return }
        store.rows[id] = row
    }

    private static func seconds(_ s: String) -> Int? {   // 2026-12-25T09:28:46.658Z
        let n = s.prefix(19).split(whereSeparator: { !$0.isNumber }).compactMap { Int($0) }
        guard n.count == 6 else { return nil }
        var t = tm(); t.tm_year = Int32(n[0] - 1900); t.tm_mon = Int32(n[1] - 1); t.tm_mday = Int32(n[2]); t.tm_hour = Int32(n[3]); t.tm_min = Int32(n[4]); t.tm_sec = Int32(n[5])
        return timegm(&t)
    }

    private static func cost(_ r: Row, _ model: String) -> Double? {
        guard var p = prices.first(where: { model == $0.model || model.hasPrefix($0.model + "-20") })?.p else { return nil }
        if model.hasPrefix("claude-haiku-5-5"), r.i + r.r + r.c5 + r.c1 > 100_000 { p = p.map { $0 * 5 } }   // its price for long prompts
        let sum = Double(r.i) * p[0] + Double(r.c5) * p[1] + Double(r.c1) * p[2] + Double(r.r) * p[3] + Double(r.o) * p[4]
        return sum / 1e6 * (r.f ? 2 : 1) + Double(r.w) * webSearch
    }

    /// Today by the hour, and the last 7 and 30 days (with today) by the day.
    private func publish() {
        let cal = Calendar.current, now = Date(), today = cal.startOfDay(for: now)
        let days = (0..<30).map { Int(cal.date(byAdding: .day, value: $0 - 29, to: today)!.timeIntervalSince1970) }
        struct Sum { var usd = 0.0, tokens = 0, read = 0, out = 0, asks = 0, unknown = 0, bars: [Double], models: [Int: (usd: Double, tokens: Int)] = [:] }
        var day = Sum(bars: Array(repeating: 0, count: 24)), week = Sum(bars: Array(repeating: 0, count: 7)), month = Sum(bars: Array(repeating: 0, count: 30))
        for r in store.rows.values {
            guard r.t >= days[0], let d = days.lastIndex(where: { $0 <= r.t }) else { continue }
            let usd = Self.cost(r, store.models[r.m]), n = r.i + r.o + r.r + r.c5 + r.c1
            func put(_ s: inout Sum, _ bar: Int) {
                s.usd += usd ?? 0; s.tokens += n; s.read += r.r; s.out += r.o; s.asks += 1; if usd == nil { s.unknown += n }
                s.bars[min(max(0, bar), s.bars.count - 1)] += usd ?? 0
                let m = s.models[r.m] ?? (0, 0); s.models[r.m] = (m.usd + (usd ?? 0), m.tokens + n)
            }
            put(&month, d); if d >= 23 { put(&week, d - 23) }
            if d == 29 { put(&day, cal.component(.hour, from: Date(timeIntervalSince1970: Double(r.t)))) }
        }
        func out(_ s: Sum) -> [String: Any] {
            ["usd": s.usd, "tokens": s.tokens, "cached": s.read, "written": s.out, "answers": s.asks, "unknown": s.unknown, "bars": s.bars.map { ($0 * 100).rounded() / 100 },
             "models": s.models.sorted { $0.value.usd > $1.value.usd }.map { ["model": store.models[$0.key], "usd": $0.value.usd, "tokens": $0.value.tokens] as [String: Any] }]
        }
        let v: [String: Any] = ["ready": !store.rows.isEmpty, "at": now.timeIntervalSince1970 * 1000, "day": out(day), "week": out(week), "month": out(month), "days": days.map { Double($0) * 1000 }]
        lock.lock(); published = v; lock.unlock()
    }
}
