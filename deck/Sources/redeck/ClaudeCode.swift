import AppKit

/// Live Claude Code sessions for the Claude Code monitor widget. Claude Code writes one file per running
/// session to ~/.claude/sessions/<pid>.json (status: busy, waiting or idle, plus what it is waiting for);
/// the session's transcript in ~/.claude/projects/*/<sessionId>.jsonl adds its cost and last reply.
final class ClaudeCode {
    private let home = NSHomeDirectory()
    private let lock = NSLock()
    private struct Tail { var cost = 0.0, last = "", question: [String: Any]? }
    private var cache: [String: (mtime: Date, tail: Tail)] = [:]   // by transcript path

    // Sessions that finished while nobody may have been looking. In memory only, guarded by lock.
    private var working: [Int32: Double] = [:]                      // pid → since when it has been working (ms)
    private var finished: [Int32: (at: Double, worked: Double)] = [:]
    private var putAway: [Int32: Double] = [:]                      // pid → the turn's end whose question was put away on a deck
    private var watcher: DispatchSourceTimer?
    private static let old = 12 * 3600_000.0                        // questions and finished sessions older than this are left out

    /// Notices sessions that finish, whether or not a deck is open.
    func start() {
        let t = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "claudecode"))
        t.schedule(deadline: .now() + 1, repeating: 3)
        t.setEventHandler { [weak self] in self?.watch() }
        t.resume(); watcher = t
    }

    private func files() -> [(pid: Int32, info: [String: Any])] {
        let dir = home + "/.claude/sessions", fm = FileManager.default
        return ((try? fm.contentsOfDirectory(atPath: dir)) ?? []).compactMap { f in
            guard f.hasSuffix(".json"), let data = fm.contents(atPath: dir + "/" + f),
                  let s = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  let pid = (s["pid"] as? NSNumber)?.int32Value, alive(pid) else { return nil }
            return (pid, s)
        }
    }

    private func watch() {
        let all = files(), now = Date().timeIntervalSince1970 * 1000
        lock.lock(); defer { lock.unlock() }
        for (pid, s) in all {
            let status = s["status"] as? String ?? "", since = (s["statusUpdatedAt"] as? NSNumber)?.doubleValue ?? now
            if status == "busy" { finished[pid] = nil; if working[pid] == nil { working[pid] = since } }
            else if status == "idle", let from = working.removeValue(forKey: pid) { finished[pid] = (since, max(0, since - from) / 1000) }
        }
        let pids = Set(all.map { $0.pid })
        working = working.filter { pids.contains($0.key) }
        finished = finished.filter { pids.contains($0.key) && now - $0.value.at < Self.old }
        putAway = putAway.filter { pids.contains($0.key) }
    }

    /// The Claude app's own link to a session, or nil for one that runs in a terminal.
    private func link(_ s: [String: Any]) -> URL? {
        guard let id = s["hostSessionId"] as? String, id.range(of: "^local_[0-9a-f-]{36}$", options: .regularExpression) != nil else { return nil }
        return URL(string: "claude://claude.ai/epitaxy/" + id)
    }

    /// Shows a session in the Claude app. Only sessions found here can be opened: a deck sends no link.
    func open(_ pid: Int32, _ done: @escaping (Bool) -> Void) {
        guard let s = files().first(where: { $0.pid == pid })?.info, let url = link(s) else { return done(false) }
        DispatchQueue.main.async { [self] in
            let ok = NSWorkspace.shared.open(url)
            if ok { lock.lock(); finished[pid] = nil; lock.unlock() }
            done(ok)
        }
    }

    /// Sends one of the answers Claude offered. `key` names the question the deck showed, so a newer one is never answered by mistake.
    /// Answers "sent" once the session is working on it, "unsure" when it was pressed but nothing started, or why it was not sent.
    func answer(_ pid: Int32, key: String, pick: Int, dry: Bool = false, _ done: @escaping (String) -> Void) {
        guard let s = files().first(where: { $0.pid == pid })?.info, let url = link(s), s["status"] as? String == "idle",
              let q = transcript(s["sessionId"] as? String ?? "").question, q["key"] as? String == key,
              let answers = q["answers"] as? [[String: Any]], answers.indices.contains(pick), answers[pick]["can"] as? Bool == true else { return done("changed") }
        let can = answers.enumerated().filter { $0.element["can"] as? Bool == true }
        ClaudeApp.answer(session: s["name"] as? String ?? "", url: url, ask: q["ask"] as? String ?? "", labels: can.map { $0.element["label"] as? String ?? "" },
                         pick: can.firstIndex { $0.offset == pick }!, dry: dry) { [self] r in
            guard r == "sent", !dry else { return done(r) }
            let end = Date().addingTimeInterval(8)
            while Date() < end { usleep(200_000); if files().first(where: { $0.pid == pid })?.info["status"] as? String != "idle" { return done("sent") } }
            done("unsure")
        }
    }

    /// "Not now" on a deck: the question and the finished mark stay away until the session works again.
    func dismiss(_ pid: Int32) {
        let since = (files().first { $0.pid == pid }?.info["statusUpdatedAt"] as? NSNumber)?.doubleValue
        lock.lock(); finished[pid] = nil; putAway[pid] = since; lock.unlock()
    }

    /// `locked`: without what was said in the sessions.
    func snapshot(locked: Bool) -> [String: Any] {
        guard FileManager.default.fileExists(atPath: home + "/.claude/sessions") else { return ["sessions": [], "access": "missing"] }
        watch()
        lock.lock(); let finished = finished, putAway = putAway; lock.unlock()
        let now = Date().timeIntervalSince1970 * 1000
        var out: [[String: Any]] = []
        for (pid, s) in files() {
            let cwd = s["cwd"] as? String ?? ""
            let sid = s["sessionId"] as? String ?? ""
            var name = (s["name"] as? String) ?? ""
            if name.isEmpty { name = cwd.contains("/scratch-workspaces/") ? "No folder" : (cwd as NSString).lastPathComponent }
            let t = transcript(sid)
            let status = s["status"] as? String ?? ""
            let since = (s["statusUpdatedAt"] as? NSNumber)?.doubleValue ?? (s["updatedAt"] as? NSNumber)?.doubleValue ?? 0
            var row: [String: Any] = [
                "pid": Int(pid), "name": name, "cwd": cwd,
                "status": status,
                "waitingFor": s["waitingFor"] as? String ?? "",
                "since": since,
                "started": (s["startedAt"] as? NSNumber)?.doubleValue ?? 0,
                "app": (s["entrypoint"] as? String) == "claude-desktop" ? "desktop" : "terminal",
                "cost": t.cost, "last": locked ? "" : t.last, "canOpen": link(s) != nil
            ]
            // A question counts when Claude has stopped working: at the end of a turn, or in the middle of one ("waiting").
            if let q = t.question, status != "busy", now - since < Self.old, putAway[pid] != since { row["question"] = locked ? [:] : q }
            if let f = finished[pid], status == "idle" { row["finished"] = f.at; row["worked"] = f.worked }
            out.append(row)
        }
        // Waiting first (they need you), then questions, finished, working, and the rest; newest change first within each.
        func rank(_ s: [String: Any]) -> Int {
            switch s["status"] as? String ?? "" { case "waiting": return 0; case "busy": return 3; default: return s["question"] != nil ? 1 : s["finished"] != nil ? 2 : 4 }
        }
        out.sort {
            let a = rank($0), b = rank($1)
            return a != b ? a < b : ($0["since"] as? Double ?? 0) > ($1["since"] as? Double ?? 0)
        }
        return ["sessions": out, "usage": usage()]
    }

    private var usageCache: (mtime: Date, value: [String: Any])?

    /// Plan limits as Claude Code last fetched them (it keeps a copy in ~/.claude.json). Nothing is sent anywhere.
    private func usage() -> [String: Any] {
        let path = home + "/.claude.json"
        guard let mtime = (try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date else { return [:] }
        lock.lock(); let hit = usageCache; lock.unlock()
        if let hit, hit.mtime == mtime { return hit.value }
        guard let data = FileManager.default.contents(atPath: path),
              let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let c = j["cachedUsageUtilization"] as? [String: Any], let u = c["utilization"] as? [String: Any] else { return hit?.value ?? [:] }
        let limits = (u["limits"] as? [[String: Any]] ?? []).map { l -> [String: Any] in
            let model = ((l["scope"] as? [String: Any])?["model"] as? [String: Any])?["display_name"] as? String
            return ["group": l["group"] as? String ?? "", "model": model ?? "", "percent": (l["percent"] as? NSNumber)?.doubleValue ?? 0,
                    "resets": l["resets_at"] as? String ?? ""]
        }
        let value: [String: Any] = ["at": (c["fetchedAtMs"] as? NSNumber)?.doubleValue ?? 0, "limits": limits]
        lock.lock(); usageCache = (mtime, value); lock.unlock()
        return value
    }

    private func alive(_ pid: Int32) -> Bool { pid > 0 && (kill(pid, 0) == 0 || errno == EPERM) }

    /// Cost so far, the last thing Claude said and the question it ended with, from the end of the transcript (cached until it changes).
    private func transcript(_ sid: String) -> Tail {
        guard !sid.isEmpty, !sid.contains("/") else { return Tail() }
        let fm = FileManager.default, root = home + "/.claude/projects"
        var path: String?
        for d in (try? fm.contentsOfDirectory(atPath: root)) ?? [] where fm.fileExists(atPath: root + "/" + d + "/" + sid + ".jsonl") {
            path = root + "/" + d + "/" + sid + ".jsonl"; break
        }
        guard let p = path, let mtime = (try? fm.attributesOfItem(atPath: p))?[.modificationDate] as? Date else { return Tail() }
        lock.lock(); let hit = cache[p]; lock.unlock()
        if let hit, hit.mtime == mtime { return hit.tail }

        var t = Tail(), looking = true, answered = Set<String>()   // looking: no question found yet, and no newer message from the user
        if let h = FileHandle(forReadingAtPath: p) {
            let size = (try? h.seekToEnd()) ?? 0
            try? h.seek(toOffset: size > 400_000 ? size - 400_000 : 0)
            let data = (try? h.readToEnd()) ?? Data()
            try? h.close()
            let lines = String(decoding: data, as: UTF8.self).split(separator: "\n")
            for line in lines.reversed() where t.cost == 0 || t.last.isEmpty || looking {
                guard let j = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any] else { continue }
                let type = j["type"] as? String
                if t.cost == 0, type == "cost-state", let c = (j["totalCostUSD"] as? NSNumber)?.doubleValue { t.cost = c }
                guard (j["isSidechain"] as? Bool) != true, type == "user" || type == "assistant" else { continue }
                let raw = (j["message"] as? [String: Any])?["content"]
                let content = raw as? [[String: Any]] ?? (raw as? String).map { [["type": "text", "text": $0]] } ?? []
                if type == "user" {
                    guard looking else { continue }
                    for block in content {
                        if let id = block["tool_use_id"] as? String { answered.insert(id) }
                        // The app and Claude Code also write to this side; their notes begin with a tag.
                        let text = (block["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                        if block["type"] as? String == "image" || !text.isEmpty && !text.hasPrefix("<"), (j["isMeta"] as? Bool) != true, (j["isCompactSummary"] as? Bool) != true { looking = false }
                    }
                    continue
                }
                for block in content.reversed() {
                    if t.last.isEmpty, block["type"] as? String == "text" {
                        let text = (block["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                        if !text.isEmpty { t.last = String(text.replacingOccurrences(of: "\n", with: " ").prefix(220)) }
                    }
                    guard looking, block["type"] as? String == "tool_use", let name = block["name"] as? String, let input = block["input"] as? [String: Any] else { continue }
                    if name.hasSuffix("__wrap_up") { looking = false; t.question = Self.question(block["id"], input["ask"], input["actions"], "label", "line", input["recap"]) }   // how the Claude app ends a turn
                    else if name == "AskUserQuestion", !answered.contains(block["id"] as? String ?? "") {
                        looking = false
                        let q = (input["questions"] as? [[String: Any]])?.first
                        t.question = Self.question(nil, q?["question"], q?["options"], "label", "description", nil)
                    }
                }
            }
        }
        lock.lock(); cache[p] = (mtime, t); lock.unlock()
        return t
    }

    /// `key`: the call that asked, for questions that can be answered from a deck. A question in the middle of a turn has none.
    private static func question(_ key: Any?, _ ask: Any?, _ answers: Any?, _ label: String, _ line: String, _ recap: Any?) -> [String: Any]? {
        guard let ask = (ask as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !ask.isEmpty else { return nil }
        let list = (answers as? [[String: Any]] ?? []).prefix(4).compactMap { a -> [String: Any]? in
            guard let l = a[label] as? String ?? a["action"] as? String else { return nil }
            // An app action (commit, open a pull request…) has a button with the app's own words: that one stays on the Mac.
            return ["label": String(l.prefix(60)), "line": String((a[line] as? String ?? "").prefix(160)), "can": key is String && a["action"] == nil && l.count <= 60]
        }
        return ["key": key as? String ?? "", "ask": String(ask.prefix(400)), "answers": Array(list), "recap": String((recap as? String ?? "").prefix(400))]
    }
}
