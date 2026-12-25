import ApplicationServices

/// Reads another app's window through Accessibility. An app can answer with a tree that never ends: Clock does while the screen is
/// locked, naming an element as its own descendant, and following that crashed Redeck. So every walk has a limit.
enum AXTree {
    private static let maxDepth = 45, maxElements = 6000

    static func get(_ e: AXUIElement, _ a: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(e, a as CFString, &v) == .success ? v : nil }
    static func kids(_ e: AXUIElement) -> [AXUIElement] { get(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] }

    /// Top down, in the order of the window; `visit` answers whether to look inside. False when the limit was reached.
    @discardableResult
    static func walk(_ root: AXUIElement, _ visit: (AXUIElement) -> Bool, stop: () -> Bool = { false }) -> Bool {
        var stack: [(AXUIElement, Int)] = [(root, 0)], seen = 0, whole = true
        while let (e, depth) = stack.popLast() {
            seen += 1
            guard seen <= maxElements else { return false }
            let inside = visit(e)
            if stop() { return whole }
            guard inside else { continue }
            guard depth < maxDepth else { whole = false; continue }
            for k in kids(e).reversed() { stack.append((k, depth + 1)) }
        }
        return whole
    }

    static func all(_ root: AXUIElement, _ ok: (AXUIElement) -> Bool) -> [AXUIElement] {
        var out: [AXUIElement] = []
        return walk(root, { if ok($0) { out.append($0) }; return true }) ? out : []   // a part of a broken tree proves nothing
    }

    static func first(_ root: AXUIElement, _ ok: (AXUIElement) -> Bool) -> AXUIElement? {
        var found: AXUIElement?
        walk(root, { if found == nil, ok($0) { found = $0 }; return true }, stop: { found != nil })
        return found
    }
}
