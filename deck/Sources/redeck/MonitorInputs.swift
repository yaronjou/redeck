import Foundation
import IOKit

/// Which cable each external monitor shows, over DDC/CI. Every monitor is asked what it has; the four fixed codes in
/// MacControls belong to one MSI model. A monitor or a dock that doesn't pass DDC/CI on gives no valid answer and is counted as silent.
final class MonitorInputs {
    static let shared = MonitorInputs()
    private let line = DispatchQueue(label: "redeck.monitor-inputs")   // one question at a time
    private var known: [String: (name: String, listed: [Int])] = [:]

    /// What each monitor said last. One that changes its input is quiet for some seconds, and one that shows another computer may stay quiet.
    private var last: [String: (name: String, now: Int, choices: [(id: Int, name: String)])] = [:]

    private typealias Create = @convention(c) (CFAllocator?, io_service_t) -> Unmanaged<CFTypeRef>?
    private typealias Move = @convention(c) (CFTypeRef, UInt32, UInt32, UnsafeMutableRawPointer, UInt32) -> IOReturn
    private let create: Create?, readI2C: Move?, writeI2C: Move?

    private init() {
        let kit = dlopen("/System/Library/Frameworks/IOKit.framework/IOKit", RTLD_NOW)
        create = dlsym(kit, "IOAVServiceCreateWithService").map { unsafeBitCast($0, to: Create.self) }
        readI2C = dlsym(kit, "IOAVServiceReadI2C").map { unsafeBitCast($0, to: Move.self) }
        writeI2C = dlsym(kit, "IOAVServiceWriteI2C").map { unsafeBitCast($0, to: Move.self) }
    }

    func list(_ done: @escaping ([String: Any]) -> Void) {
        line.async {
            var out: [[String: Any]] = [], silent = 0
            func add(_ id: String, quiet: Bool) {
                guard let l = self.last[id] else { silent += 1; return }
                out.append(["id": id, "name": l.name, "now": l.now, "quiet": quiet, "inputs": l.choices.map { ["id": $0.id, "name": $0.name] as [String: Any] }])
            }
            for (id, s) in self.monitors() {
                guard let now = self.shown(s) else { add(id, quiet: true); continue }
                // Asked once per plug, and not at all when the monitor uses its own numbers: an MSI MD342CQP gave no description,
                // and after the question it answered nothing any more.
                if self.known[id] == nil, !(5...8).contains(now) { let c = self.describe(s); self.known[id] = (Self.model(c), Self.listed(c)) }
                let k = self.known[id], name = k?.name ?? ""
                self.last[id] = (name.isEmpty ? "Monitor \(out.count + 1)" : name, now, Self.choices(now: now, listed: k?.listed ?? []))
                add(id, quiet: false)
            }
            done(["ok": true, "monitors": out, "silent": silent])
        }
    }

    /// Only an input that the monitor offers.
    func set(_ id: String, _ input: Int, _ done: @escaping ([String: Any]) -> Void) {
        line.async {
            guard let s = self.monitors().first(where: { $0.0 == id })?.1 else { return done(["ok": false, "error": "gone"]) }
            guard self.last[id]?.choices.contains(where: { $0.id == input }) == true else { return done(["ok": false, "error": "no-input"]) }
            let ok = self.write(s, [0x03, 0x60, 0, UInt8(input)], seed: 0x3F)
            if ok { self.last[id]?.now = input }
            done(ok ? ["ok": true] : ["ok": false, "error": "failed"])
        }
    }

    // MARK: the cable

    private func monitors() -> [(String, CFTypeRef)] {
        guard let create else { return [] }
        var it: io_iterator_t = 0, out: [(String, CFTypeRef)] = []
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("DCPAVServiceProxy"), &it) == KERN_SUCCESS else { return [] }
        defer { IOObjectRelease(it) }
        while case let e = IOIteratorNext(it), e != 0 {
            defer { IOObjectRelease(e) }
            guard IORegistryEntryCreateCFProperty(e, "Location" as CFString, nil, 0)?.takeRetainedValue() as? String == "External", let s = create(nil, e)?.takeRetainedValue() else { continue }
            var n: UInt64 = 0; IORegistryEntryGetRegistryEntryID(e, &n)   // new after every replug
            out.append((String(n), s))
        }
        return out
    }
    private func write(_ s: CFTypeRef, _ body: [UInt8], seed: UInt8) -> Bool {
        guard let writeI2C else { return false }
        var b = [UInt8(0x80 | body.count)] + body; b.append(b.reduce(seed, ^))
        return writeI2C(s, 0x37, 0x51, &b, UInt32(b.count)) == KERN_SUCCESS
    }
    private func ask(_ s: CFTypeRef, _ body: [UInt8], seed: UInt8, size: Int) -> [UInt8]? {
        guard let readI2C, write(s, body, seed: seed) else { return nil }
        usleep(60_000)
        var b = [UInt8](repeating: 0, count: size)
        guard readI2C(s, 0x37, 0x51, &b, UInt32(size)) == KERN_SUCCESS, b[0] == 0x6E, b[1] & 0x80 != 0 else { return nil }
        let n = Int(b[1] & 0x7F) + 2; guard n < size, b[0..<n].reduce(0x50, ^) == b[n] else { return nil }   // the monitor's checksum
        return b
    }
    private func shown(_ s: CFTypeRef) -> Int? {
        for turn in 0..<4 {
            if let b = ask(s, [0x01, 0x60], seed: turn % 2 == 0 ? 0x3F : 0x6E, size: 12), b[2] == 0x02, b[3] == 0, b[4] == 0x60 { return Int(b[9]) }
            usleep(50_000)
        }
        return nil
    }
    private func describe(_ s: CFTypeRef) -> String {
        var text: [UInt8] = [], misses = 0
        while text.count < 8192, misses < 4 {
            guard let b = ask(s, [0xF3, UInt8(text.count >> 8), UInt8(text.count & 0xFF)], seed: 0x3F, size: 40), b[2] == 0xE3, Int(b[3]) << 8 | Int(b[4]) == text.count else { misses += 1; usleep(50_000); continue }
            let n = Int(b[1] & 0x7F) - 3; if n <= 0 { break }
            text += b[5..<(5 + n)]; misses = 0
        }
        return misses < 4 ? String(decoding: text.filter { $0 != 0 }, as: UTF8.self) : ""
    }

    // MARK: what it says (the same rules as platforms/windows/Core/Inputs.cs)

    static func listed(_ caps: String) -> [Int] {
        guard let at = caps.range(of: "vcp", options: .caseInsensitive) else { return [] }
        var depth = 0, word = "", mine = false, found: [Int] = []
        for c in caps[at.upperBound...] {
            if c.isASCII, c.isHexDigit { word.append(c); continue }
            if depth == 2, mine, let n = Int(word, radix: 16), !found.contains(n) { found.append(n) }
            if c == "(" { depth += 1; if depth == 2 { mine = word == "60" } } else if c == ")" { depth -= 1; if depth <= 0 { break } }
            word = ""
        }
        return found
    }
    static func model(_ caps: String) -> String {
        guard let a = caps.range(of: "model(", options: .caseInsensitive), let b = caps[a.upperBound...].firstIndex(of: ")") else { return "" }
        return String(caps[a.upperBound..<b].prefix(40)).trimmingCharacters(in: .whitespaces)
    }
    static func choices(now: Int, listed given: [Int]) -> [(id: Int, name: String)] {
        let own = [0x11: 5, 0x12: 6, 0x0F: 7, 0x10: 8, 0x1B: 8], names = [1: "VGA", 2: "VGA 2", 3: "DVI", 4: "DVI 2", 0x0F: "DisplayPort", 0x10: "DisplayPort 2", 0x11: "HDMI 1", 0x12: "HDMI 2", 0x1B: "USB-C"]
        let list = given.isEmpty ? [0x0F, 0x11, 0x12] : given; func name(_ n: Int) -> String { names[n] ?? "Input \(n)" }
        // Some MSI monitors list the usual numbers but use their own (7 for DisplayPort is a guess).
        if (5...8).contains(now), !list.contains(now) { var seen = Set<Int>(), all = list.compactMap { n in own[n].flatMap { seen.insert($0).inserted ? ($0, name(n)) : nil } }
            if !seen.contains(now) { all.append((now, [5: "HDMI 1", 6: "HDMI 2", 7: "DisplayPort", 8: "USB-C"][now]!)) }   // what it shows now is always there, so there is a way back
            return all
        }
        return (list.contains(now) || now == 0 ? list : list + [now]).map { ($0, name($0)) }
    }
}
