import Foundation

/// Permission requests from Claude Code, waiting for an answer on a deck. The hook (claude-hook/approve.py) adds one and
/// keeps asking for the answer; when it stops asking (answered on the Mac, session closed) the request disappears.
/// Kept in memory only. Touched only on server.queue.
enum Approvals {
    struct Item { let id: String, at: Date, info: [String: Any]; var asked: Date; var answer: Bool? }
    private static var items: [Item] = []

    /// Adds a request and returns its id, or nil when nobody could answer it: no deck in front of the user, or the Mac is locked.
    static func add(_ body: Data, deckSeen: Date?, locked: Bool) -> String? {
        guard !locked, let deckSeen, Date().timeIntervalSince(deckSeen) < 8, items.count < 20,
              let j = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] else { return nil }
        func text(_ k: String, _ max: Int) -> String { String((j[k] as? String ?? "").prefix(max)) }
        guard let detail = j["detail"] as? String, detail.count <= 6000 else { return nil }   // never ask about something shown only in part
        let id = UUID().uuidString.lowercased()
        items.append(Item(id: id, at: Date(), info: ["project": text("project", 120), "tool": text("tool", 120), "note": text("note", 300), "detail": detail], asked: Date()))
        return id
    }

    /// The hook asking: "allow", "deny", "wait", or "gone". An answer is given out once.
    static func poll(_ id: String) -> String {
        drop()
        guard let i = items.firstIndex(where: { $0.id == id }) else { return "gone" }
        if let a = items[i].answer { items.remove(at: i); return a ? "allow" : "deny" }
        items[i].asked = Date()
        return "wait"
    }

    /// The hook: answered on the Mac or in a browser.
    static func withdraw(_ id: String) { items.removeAll { $0.id == id } }

    static func answer(_ id: String, _ allow: Bool) -> Bool {
        drop()
        guard let i = items.firstIndex(where: { $0.id == id && $0.answer == nil }) else { return false }
        items[i].answer = allow
        return true
    }

    /// For the decks, oldest first.
    static func waiting(locked: Bool) -> [[String: Any]] {
        drop()
        return locked ? [] : items.filter { $0.answer == nil }.map { $0.info.merging(["id": $0.id, "at": $0.at.timeIntervalSince1970 * 1000]) { $1 } }
    }

    private static func drop() { let now = Date(); items.removeAll { now.timeIntervalSince($0.asked) > 5 } }
}
