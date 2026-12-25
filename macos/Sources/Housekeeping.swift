// Folio for macOS: tidying up. What runs that ended badly left under the caches folder; and the named libraries
// (--profile NAME), which tests make by the hundred: listing them, deleting one, deleting those nobody uses.

import Foundation
import WebKit

enum Housekeeping {
    // ------------------------------------------------------------------ who is alive
    /// Is there a process with this id, and is it a Folio?
    static func isFolio(_ pid: pid_t) -> Bool {
        guard pid > 0 else { return false }
        if kill(pid, 0) != 0, errno == ESRCH { return false }
        var buffer = [CChar](repeating: 0, count: 4 * Int(MAXPATHLEN))
        let n = proc_pidpath(pid, &buffer, UInt32(buffer.count))
        guard n > 0 else { return true } // (alive, and nothing says what it is: better taken for one)
        return (String(cString: buffer) as NSString).lastPathComponent == "Folio"
    }

    // ------------------------------------------------------------------ files on their way that nobody will come for
    static let journalName = "writing.txt"

    /// A file that is being written beside its destination (Bridge.install) has this kind of name, and no other file has.
    static func isStagingName(_ name: String) -> Bool {
        let hex = CharacterSet(charactersIn: "0123456789abcdefABCDEF")
        guard name.hasPrefix(".folio-"), name.hasSuffix(".part"), name.count == 20 else { return false }
        return name.dropFirst(7).dropLast(5).unicodeScalars.allSatisfy { hex.contains($0) }
    }

    /// At every launch: the folders of runs that are over (Run-<pid>, Test-<pid>). A run removes its own when it
    /// ends; one that crashed or was killed could not. What such a run was writing beside a destination when it
    /// died goes too (it kept a list). → what was removed, for the log.
    @discardableResult
    static func sweepRuns() -> [String] {
        let fm = FileManager.default
        var removed: [String] = []
        let entries = (try? fm.contentsOfDirectory(at: Paths.caches, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        for entry in entries {
            let name = entry.lastPathComponent
            if let dash = name.firstIndex(of: "-"), ["Run", "Test"].contains(String(name[..<dash])), let pid = pid_t(name[name.index(after: dash)...]) {
                guard pid != getpid(), !isFolio(pid) else { continue }
                if let list = try? String(contentsOf: entry.appendingPathComponent(journalName), encoding: .utf8) {
                    for line in list.split(separator: "\n") where isStagingName((String(line) as NSString).lastPathComponent) {
                        if (try? fm.removeItem(atPath: String(line))) != nil { removed.append(String(line)) }
                    }
                }
                if (try? fm.removeItem(at: entry)) != nil { removed.append(name) }
            } else if name == "Uploads" || name == "Downloads" {
                // (where a Folio built before runs had folders of their own kept them; one may still be running,
                // so only what has lain there for a day goes)
                for old in (try? fm.contentsOfDirectory(at: entry, includingPropertiesForKeys: [.contentModificationDateKey])) ?? [] {
                    let date = (try? old.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? Date()
                    if Date().timeIntervalSince(date) > 86400, (try? fm.removeItem(at: old)) != nil { removed.append("\(name)/\(old.lastPathComponent)") }
                }
            }
        }
        return removed
    }

    // ------------------------------------------------------------------ the named libraries
    struct Library {
        /// nil: a store with no lock file to say what it is called (its lock was removed, or it was never opened).
        var name: String?
        var identifier: UUID
        var folder: URL
        var onDisk: Bool
        var lastOpened: Date?
        var holder: pid_t?
    }

    static var storesFolder: URL { Paths.webKit.appendingPathComponent("WebsiteDataStore", isDirectory: true) }

    /// Every separate library there is a trace of: a lock file, a store on disk, or both.
    /// `unnamed: false`: only those whose name is on record (the others have to be walked through to tell
    /// when they were last written, which takes its time when tests have left hundreds).
    static func libraries(unnamed: Bool = true) -> [Library] {
        var out: [Library] = []
        var seen = Set<String>()
        for name in LibraryLock.knownProfiles() {
            let id = Profile.uuid(for: name)
            let folder = Profile.dataDirectory(for: name)
            seen.insert(id.uuidString.lowercased())
            out.append(Library(name: name, identifier: id, folder: folder, onDisk: FileManager.default.fileExists(atPath: folder.path),
                               lastOpened: LibraryLock.lastOpened(name), holder: LibraryLock.holder(of: name)))
        }
        guard unnamed else { return out }
        for entry in ((try? FileManager.default.contentsOfDirectory(atPath: storesFolder.path)) ?? []).sorted() {
            guard !seen.contains(entry.lowercased()), let id = UUID(uuidString: entry) else { continue }
            let folder = storesFolder.appendingPathComponent(entry, isDirectory: true)
            out.append(Library(name: nil, identifier: id, folder: folder, onDisk: true, lastOpened: newest(in: folder), holder: nil))
        }
        return out
    }

    /// When anything in a folder was last written.
    static func newest(in folder: URL) -> Date? {
        var latest = (try? folder.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
        guard let walk = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.contentModificationDateKey]) else { return latest }
        for case let url as URL in walk {
            guard let date = (try? url.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate else { continue }
            if latest == nil || date > latest! { latest = date }
        }
        return latest
    }

    private static let stamp: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd HH:mm"
        return f
    }()

    private static func size(_ bytes: Int64) -> String {
        bytes < 1_000_000 ? "\(max(bytes > 0 ? 1 : 0, bytes / 1000)) KB" : String(format: "%.1f MB", Double(bytes) / 1e6)
    }

    /// --list-profiles
    static func list() -> String {
        let all = libraries()
        var lines: [String] = []
        var total: Int64 = 0
        var stale = 0
        for lib in all {
            guard lib.onDisk else {
                stale += 1
                continue
            }
            let bytes = Snapshots.measure(lib.folder).1
            total += bytes
            let name = lib.name ?? "(no name) \(lib.identifier.uuidString.lowercased())"
            let when = lib.lastOpened.map { stamp.string(from: $0) } ?? "?"
            let state = lib.holder.map { "   open in process \($0)" } ?? ""
            lines.append("\(name.padding(toLength: max(32, name.count), withPad: " ", startingAt: 0))  \(size(bytes).padding(toLength: 10, withPad: " ", startingAt: 0))  last opened \(when)\(state)")
        }
        lines.append("\(lines.count) separate \(lines.count == 1 ? "library" : "libraries"), \(size(total)), in \(storesFolder.path)")
        if stale > 0 { lines.append("(\(stale) lock \(stale == 1 ? "file" : "files") without a library; --delete-profiles removes them)") }
        lines.append("The real library is not one of these: \(Profile.dataDirectory(for: nil).path)")
        return lines.joined(separator: "\n")
    }

    /// Remove one named library: WebKit's store, what WebKit leaves of its folder, the shell's settings for it,
    /// its lock. `completion` gets what went wrong, or nil. The caller holds its lock (or knows it has none).
    static func delete(_ lib: Library, completion: @escaping (String?) -> Void) {
        // WebKit answers on its main run loop, which it only sets up once something of WebKit has been made; asked to
        // remove a store before that, it crashes when it is done (found by trying, macOS 26). A store that keeps
        // nothing on disk is enough to get it going.
        _ = WKWebsiteDataStore.nonPersistent()
        WKWebsiteDataStore.remove(forIdentifier: lib.identifier) { error in
            // (WebKit refuses while an app has the library open; what it leaves of the folder goes too)
            if let error, FileManager.default.fileExists(atPath: lib.folder.path) { return completion(error.localizedDescription) }
            try? FileManager.default.removeItem(at: lib.folder)
            if let name = lib.name {
                UserDefaults.standard.removeObject(forKey: Profile.defaultsKey("lastPageColor", profile: name))
                UserDefaults.standard.removeObject(forKey: "NSWindow Frame \(Profile.frameName(for: name))")
                UserDefaults.standard.synchronize()
                LibraryLock.forget(name)
            }
            completion(FileManager.default.fileExists(atPath: lib.folder.path) ? "its folder could not be removed" : nil)
        }
    }

    /// Remove the separate libraries that nobody is using: not open now, and last opened longer ago than
    /// `olderThan` seconds (a test between two launches has its library closed for a moment). The real library
    /// is never among them. Says what it kept and what it deleted, a line each, and a total.
    /// `pattern`: the named libraries whose names fit it; nil: the ones without a name on record.
    /// `dryRun`: nothing is deleted; what would be is said.
    static func deleteMatching(_ pattern: String?, olderThan: TimeInterval, dryRun: Bool, done: @escaping (Int32) -> Void) {
        let now = Date()
        var queue: [Library] = []
        var kept = 0
        for lib in libraries(unnamed: pattern == nil) {
            if let pattern {
                guard let name = lib.name, fnmatch(pattern, name, 0) == 0 else { continue }
            } else if lib.name != nil { continue }
            if let holder = lib.holder {
                print("kept     \(lib.name ?? lib.identifier.uuidString.lowercased())   (open in process \(holder))")
                kept += 1
                continue
            }
            if let opened = lib.lastOpened, now.timeIntervalSince(opened) < olderThan {
                print("kept     \(lib.name ?? lib.identifier.uuidString.lowercased())   (opened \(Int(now.timeIntervalSince(opened) / 60)) minutes ago)")
                kept += 1
                continue
            }
            queue.append(lib)
        }
        if dryRun {
            for lib in queue { print("would delete  \(lib.name ?? lib.identifier.uuidString.lowercased())") }
            print("\(queue.count) would be deleted, \(kept) kept; nothing was deleted (--dry-run)")
            return done(0)
        }
        var deleted = 0
        var failed = 0
        func next() {
            guard !queue.isEmpty else {
                print("\(deleted) deleted, \(kept) kept\(failed > 0 ? ", \(failed) could not be deleted" : "")")
                return done(failed > 0 ? 1 : 0)
            }
            let lib = queue.removeFirst()
            let shown = lib.name ?? lib.identifier.uuidString.lowercased()
            if let name = lib.name, let holder = LibraryLock.take(for: name) {
                print("kept     \(shown)   (open in process \(holder))")
                kept += 1
                return next()
            }
            guard lib.onDisk else {
                // (a lock file and nothing else)
                if let name = lib.name { LibraryLock.forget(name) }
                return next()
            }
            delete(lib) { error in
                if let error {
                    print("FAILED   \(shown)   (\(error))")
                    failed += 1
                    if let name = lib.name { LibraryLock.release(name) }
                } else {
                    print("deleted  \(shown)")
                    deleted += 1
                }
                next()
            }
        }
        next()
    }
}
