// Folio for macOS: snapshots of the library.
//
// Once a day at most, and when another build of Folio starts than the one that made the last, at launch and before
// WebKit has opened anything, the folder WebKit keeps the library in is copied
// to ~/Library/Application Support/Folio/Snapshots/<yyyy-MM-dd HHmm>/ as APFS clones: no bytes are copied, and a
// snapshot takes room only as the library changes afterwards. The newest seven are kept. Nothing here may ever stop
// the app from starting.

import Foundation

struct SnapshotReport {
    var source = ""
    var root = ""
    var ran = false
    /// Name of the snapshot made in this run, if one was.
    var created: String?
    /// Why none was made.
    var skipped: String?
    var removed: [String] = []
    var kept: [String] = []
    /// Snapshots whose names lie in the future (the clock was set back, or someone made the folder): left alone.
    var ahead: [String] = []
    var files = 0
    var bytes: Int64 = 0
    var milliseconds = 0.0
    var error: String?

    var dictionary: [String: Any] {
        var d: [String: Any] = ["source": source, "root": root, "ran": ran, "removed": removed, "kept": kept, "ahead": ahead, "files": files, "bytes": bytes, "milliseconds": milliseconds]
        if let created { d["created"] = created }
        if let skipped { d["skipped"] = skipped }
        if let error { d["error"] = error }
        return d
    }
}

enum Snapshots {
    static let minimumAge: TimeInterval = 20 * 3600
    static let keep = 7
    private static let incoming = ".incoming"
    /// A file in the snapshots' folder: which build of Folio made the last one.
    private static let madeBy = ".made-by"

    private static let nameFormat: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.dateFormat = "yyyy-MM-dd HHmm"
        return f
    }()

    static func name(for date: Date) -> String { nameFormat.string(from: date) }
    static func date(of name: String) -> Date? { name.count == 15 ? nameFormat.date(from: name) : nil }

    /// The snapshots there are, oldest first. Only folders named as this makes them count.
    static func list(in root: URL) -> [String] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []
        return names.filter { date(of: $0) != nil }.sorted()
    }

    /// What happens at launch. Never throws; what went wrong is in the report.
    /// `build`: of the Folio that is starting. If another one made the last snapshot, one is made however young that is:
    /// the library as it was before a new version first opened it.
    static func run(source: URL, root: URL, now: Date = Date(), minimumAge: TimeInterval = Snapshots.minimumAge, keep: Int = Snapshots.keep, build: String? = nil) -> SnapshotReport {
        let started = Date()
        var report = make(source: source, root: root, now: now, minimumAge: minimumAge, keep: keep, build: build)
        report.milliseconds = (Date().timeIntervalSince(started) * 10000).rounded() / 10
        return report
    }

    private static func make(source: URL, root: URL, now: Date, minimumAge: TimeInterval, keep: Int, build: String?) -> SnapshotReport {
        var report = SnapshotReport(source: source.path, root: root.path)
        let fm = FileManager.default
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: source.path, isDirectory: &isDir), isDir.boolValue else {
            report.skipped = "no library on disk yet"
            return report
        }
        report.ran = true
        do {
            try fm.createDirectory(at: root, withIntermediateDirectories: true)
            writeReadme(in: root, source: source)
            // (what an interrupted run left behind)
            try? fm.removeItem(at: root.appendingPathComponent(incoming))

            // A snapshot named for a time that has not come yet (the clock was wrong when it was made, or was set
            // back since; an hour is repeated every autumn) says nothing about how long ago the last one was made.
            // Counted, it would stop every snapshot until its date came round, and would be the last to be
            // pruned: so it is neither counted nor pruned, and once its time has come it is a snapshot like any other.
            let isAhead = { (name: String) -> Bool in (date(of: name) ?? now) > now }
            report.ahead = list(in: root).filter(isAhead)
            let existing = list(in: root).filter { !isAhead($0) }
            let mark = root.appendingPathComponent(madeBy)
            let isNew = build != nil && (try? String(contentsOf: mark, encoding: .utf8)) != build
            if !isNew, let newest = existing.last, let made = date(of: newest), now.timeIntervalSince(made) < minimumAge {
                report.skipped = String(format: "the newest snapshot is %.1f hours old", now.timeIntervalSince(made) / 3600)
            } else if !canClone(from: source, into: root) {
                report.skipped = "this disk cannot make copies that take no room (not APFS, or two different disks)"
            } else {
                let name = self.name(for: now)
                let dest = root.appendingPathComponent(name, isDirectory: true)
                if fm.fileExists(atPath: dest.path) {
                    report.skipped = "there is one from this minute already"
                } else {
                    // made under another name first: a snapshot is either whole or not there
                    let staging = root.appendingPathComponent(incoming, isDirectory: true)
                    try fm.createDirectory(at: staging, withIntermediateDirectories: true)
                    let target = staging.appendingPathComponent(source.lastPathComponent, isDirectory: true)
                    let flags = copyfile_flags_t(COPYFILE_RECURSIVE | COPYFILE_CLONE)
                    if copyfile(source.path, target.path, nil, flags) != 0 {
                        let code = errno
                        try? fm.removeItem(at: staging)
                        throw NSError(domain: NSPOSIXErrorDomain, code: Int(code), userInfo: [NSLocalizedDescriptionKey: "copying the library failed: \(String(cString: strerror(code)))"])
                    }
                    try fm.moveItem(at: staging, to: dest)
                    report.created = name
                    if let build { try? build.write(to: mark, atomically: true, encoding: .utf8) }
                    (report.files, report.bytes) = measure(dest)
                }
            }
            // the newest stay
            let all = list(in: root).filter { !isAhead($0) }
            for old in all.dropLast(max(1, keep)) {
                do {
                    try fm.removeItem(at: root.appendingPathComponent(old, isDirectory: true))
                    report.removed.append(old)
                } catch {
                    report.error = "could not remove the old snapshot \(old): \(error.localizedDescription)"
                }
            }
            report.kept = list(in: root)
        } catch {
            report.error = error.localizedDescription
        }
        return report
    }

    /// Clones are only possible within one APFS volume.
    static func canClone(from source: URL, into root: URL) -> Bool {
        let keys: Set<URLResourceKey> = [.volumeSupportsFileCloningKey, .volumeIdentifierKey]
        guard let a = try? source.resourceValues(forKeys: keys), let b = try? root.resourceValues(forKeys: keys) else { return false }
        guard a.volumeSupportsFileCloning == true, b.volumeSupportsFileCloning == true else { return false }
        guard let va = a.volumeIdentifier, let vb = b.volumeIdentifier else { return false }
        return va.isEqual(vb)
    }

    /// How many files a folder holds, and their sizes added up.
    static func measure(_ dir: URL) -> (Int, Int64) {
        var files = 0
        var bytes: Int64 = 0
        let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey]
        guard let walk = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: keys) else { return (0, 0) }
        for case let url as URL in walk {
            guard let v = try? url.resourceValues(forKeys: Set(keys)), v.isRegularFile == true else { continue }
            files += 1
            bytes += Int64(v.fileSize ?? 0)
        }
        return (files, bytes)
    }

    static func readme(source: URL) -> String {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let shown = source.path.hasPrefix(home) ? "~" + source.path.dropFirst(home.count) : source.path
        let parent = (shown as NSString).deletingLastPathComponent
        let folder = source.lastPathComponent
        // (in Terminal "~" means nothing inside quotes)
        let shell = parent.hasPrefix("~") ? "$HOME" + parent.dropFirst() : parent
        return """
        Study Shelf: snapshots of your library
        ======================================

        Each folder here is a copy of your whole Study Shelf library (every book, your place in it, bookmarks, notes,
        everything you marked, and the settings) as it was at the date and time in the folder's name
        (year-month-day, then hour and minute). Study Shelf makes one when it starts, at most once a day, and one more
        before a new version of it opens the library for the first time. It keeps the newest \(keep). They are made
        the way the Finder duplicates a file on this disk: at first a snapshot takes no room at all, and it only
        starts to take room as the library changes afterwards.

        You should never need them. If the library is ever damaged or something was lost, this is how to go back:

          1. Quit Study Shelf (Study Shelf > Quit Study Shelf).
          2. In the Finder choose Go > Go to Folder… and type:   \(parent)
          3. There is a folder called "\(folder)". Rename it to "\(folder) (broken)". Do not delete it yet.
          4. Open the snapshot you want to go back to (in this folder). Inside it is a folder called "\(folder)".
             Copy that folder (hold Option while you drag it) into the folder from step 2.
          5. Start Study Shelf. Your library is as it was when that snapshot was made.
          6. When you are sure all is well, you can throw away "\(folder) (broken)".

        To go back to where you were before step 3, quit Study Shelf, delete the "\(folder)" you copied in, and rename
        "\(folder) (broken)" back to "\(folder)".

        The same from Terminal, for the snapshot named 2026-01-31 0915:

          mv "\(shell)/\(folder)" "\(shell)/\(folder) (broken)"
          cp -cR "$HOME/Library/Application Support/Folio/Snapshots/2026-01-31 0915/\(folder)" "\(shell)/"

        A snapshot is not a backup on another disk: if this Mac's disk fails, the snapshots go with it. For that,
        use File > Back Up Library… in Study Shelf now and then, and keep the file somewhere else.

        You may delete any of these folders at any time; Study Shelf only ever reads the newest one's name.

        """
    }

    static func writeReadme(in root: URL, source: URL) {
        let url = root.appendingPathComponent("README.txt")
        let text = readme(source: source)
        if let old = try? String(contentsOf: url, encoding: .utf8), old == text { return }
        try? text.write(to: url, atomically: true, encoding: .utf8)
    }
}
