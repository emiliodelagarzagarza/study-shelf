// Folio for macOS: what the page can ask of the app: window.folioNative (Resources/shim.js) posts messages here and
// gets a promise back. Files come as uploads (SchemeHandler.swift) and are named here by their id.
//
// In test modes nothing here shows a panel or touches the real clipboard: files are "saved" into <out>/saved/, and
// the clipboard is a pasteboard of the test's own, which the test reads back.

import AppKit
import UniformTypeIdentifiers
import WebKit

/// What the bridge needs of the rest of the app.
protocol BridgeHost: AnyObject {
    var window: NSWindow? { get }
    func pageIsReady()
    func pageColorChanged(hex: String, theme: String?, night: Bool)
    func consoleMessage(level: String, text: String)
    func openPanelHint(accept: String, multiple: Bool, directory: Bool)
    /// A link out into the world that the person clicked. → whether it was handed to the browser (or the mail program).
    func openExternal(_ address: String) -> Bool
}

/// A save was called off while its file was being written.
struct SaveCancelled: LocalizedError {
    var errorDescription: String? { "the save was cancelled" }
}

/// Files on their way to the place chosen for them: counted from the moment the place is known until the file
/// stands there whole (or the attempt has failed), so that quitting can wait for them. Main thread, but for the
/// two things marked.
final class Saves {
    final class Ticket {
        let dest: URL
        private let lock = NSLock()
        private var called = false
        init(dest: URL) { self.dest = dest }
        /// (any thread) Called off: whoever is writing stops at the next piece and removes what it has written.
        var cancelled: Bool {
            lock.lock()
            defer { lock.unlock() }
            return called
        }
        func cancel() {
            lock.lock()
            called = true
            lock.unlock()
        }
    }

    private var tickets: [ObjectIdentifier: Ticket] = [:]
    /// One fewer or one more.
    var onChange: (() -> Void)?
    /// Test modes: write as if the destination were on another disk (a copy, piece by piece), and how long to
    /// dawdle over each piece (seconds).
    var forceCopy = false
    var pieceDelay: TimeInterval = 0
    /// Test modes: how large a piece is (bytes; 4 MB otherwise).
    var pieceSize = 4 << 20

    var count: Int { tickets.count }
    var names: [String] { tickets.values.map { $0.dest.lastPathComponent }.sorted() }

    func begin(_ dest: URL) -> Ticket {
        let ticket = Ticket(dest: dest)
        tickets[ObjectIdentifier(ticket)] = ticket
        onChange?()
        return ticket
    }

    func end(_ ticket: Ticket) {
        guard tickets.removeValue(forKey: ObjectIdentifier(ticket)) != nil else { return }
        onChange?()
    }

    func cancelAll() {
        for ticket in tickets.values { ticket.cancel() }
    }

    // What is being written beside a destination, by its full path, one to a line: should the app die in the
    // middle (a crash, the power), the next launch finds the list in this run's folder and removes the pieces
    // (Housekeeping.sweepRuns). (any thread)
    private let journalLock = NSLock()
    private var journal = Set<String>()
    var journalURL: URL?

    func writing(_ staging: URL, _ on: Bool) {
        guard let journalURL else { return }
        journalLock.lock()
        defer { journalLock.unlock() }
        if on { journal.insert(staging.path) } else { journal.remove(staging.path) }
        if journal.isEmpty {
            try? FileManager.default.removeItem(at: journalURL)
        } else {
            try? FileManager.default.createDirectory(at: journalURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? Data((journal.sorted().joined(separator: "\n") + "\n").utf8).write(to: journalURL, options: .atomic)
        }
    }
}

final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let name = "folio"

    let options: Options
    let uploads: Uploads
    weak var host: BridgeHost?

    /// The clipboard: the real one, or in a test one of its own.
    let pasteboard: NSPasteboard
    /// Where files put on the clipboard are kept.
    let clipboardDir: URL
    /// Test modes: where "saved" files go instead of a save panel.
    let savedDir: URL?
    private(set) var savedFiles: [String] = []
    private(set) var lastBadge: String?
    /// Files on their way to their place.
    let saves = Saves()
    /// Test modes: what the next save panels are answered with, in turn ("cancel", "fail"; anything else, or
    /// nothing queued: saved into <out>/saved/).
    var queuedSaveAnswers: [String] = []
    /// Test modes: the links the page asked to have opened in the browser (none is opened in a test).
    private(set) var externalAsked: [String] = []
    private let work = DispatchQueue(label: "local.folio.bridge", qos: .userInitiated)

    init(options: Options, uploads: Uploads, outDir: URL?) {
        self.options = options
        self.uploads = uploads
        if options.isTestMode {
            pasteboard = NSPasteboard(name: NSPasteboard.Name("local.folio.reader.test.\(ProcessInfo.processInfo.processIdentifier)"))
            clipboardDir = Paths.run(test: true).appendingPathComponent("Clipboard", isDirectory: true)
            savedDir = outDir?.appendingPathComponent("saved", isDirectory: true)
        } else {
            pasteboard = .general
            clipboardDir = Paths.caches.appendingPathComponent("Clipboard", isDirectory: true)
            savedDir = nil
        }
        super.init()
        saves.journalURL = Paths.run(test: options.isTestMode).appendingPathComponent(Housekeeping.journalName)
    }

    // ------------------------------------------------------------------ housekeeping
    private static let heldKey = "clipboardFileChangeCount"

    /// At launch: files once put on the clipboard are thrown away, unless the clipboard has not changed since the
    /// last one was put there (then it may still be pasted). Only the clipboard's counter is looked at, never
    /// what is on it: reading the clipboard unasked is something macOS tells the user about.
    func cleanClipboardFiles() {
        guard !options.isTestMode else { return }
        let fm = FileManager.default
        guard let entries = try? fm.contentsOfDirectory(at: clipboardDir, includingPropertiesForKeys: nil), !entries.isEmpty else { return }
        let defaults = UserDefaults.standard
        if defaults.object(forKey: Self.heldKey) != nil, defaults.integer(forKey: Self.heldKey) == pasteboard.changeCount { return }
        for entry in entries { try? fm.removeItem(at: entry) }
        defaults.removeObject(forKey: Self.heldKey)
    }

    /// When a test ends: its clipboard goes (its files go with the run's folder: AppDelegate.cleanUp).
    func endTest() {
        guard options.isTestMode else { return }
        pasteboard.releaseGlobally()
    }

    // ------------------------------------------------------------------ messages
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        var answered = false
        let reply: (Any?, String?) -> Void = { value, error in
            guard !answered else { return }
            answered = true
            replyHandler(value, error)
        }
        let origin = message.frameInfo.securityOrigin
        // (port 0: none. folio://app:99 would be another origin, with another, empty library)
        guard message.frameInfo.isMainFrame, origin.protocol == SchemeHandler.scheme, origin.host == SchemeHandler.host, origin.port == 0 else {
            return reply(nil, "not allowed from here")
        }
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return reply(nil, "not a message") }
        let string = { (key: String) -> String in (body[key] as? String) ?? "" }

        switch op {
        case "ready":
            host?.pageIsReady()
            reply(true, nil)

        case "theme":
            host?.pageColorChanged(hex: string("color"), theme: body["theme"] as? String, night: (body["night"] as? Bool) ?? false)
            reply(true, nil)

        case "console":
            host?.consoleMessage(level: string("level"), text: string("text"))
            reply(true, nil)

        case "log":
            print("[page] \(string("text"))")
            reply(true, nil)

        case "openPanelHint":
            host?.openPanelHint(accept: string("accept"), multiple: (body["multiple"] as? Bool) ?? false, directory: (body["directory"] as? Bool) ?? false)
            reply(true, nil)

        case "setBadge":
            let text = body["text"] as? String
            lastBadge = (text?.isEmpty ?? true) ? nil : text
            NSApp.dockTile.badgeLabel = lastBadge
            reply(true, nil)

        case "copyText":
            pasteboard.clearContents()
            reply(pasteboard.setString(string("text"), forType: .string), nil)

        case "testPasteboardText":
            // (test modes: what navigator.clipboard.readText gives; never the real clipboard)
            guard options.isTestMode else { return reply(nil, "only in a test") }
            reply(pasteboard.string(forType: .string) ?? "", nil)

        case "saveFile":
            guard let file = upload(body, reply) else { return }
            saveFile(file.url, suggestedName: string("name"), reply: reply)

        case "copyFile":
            guard let file = upload(body, reply) else { return }
            copyFile(file.url, name: string("name"), reply: reply)

        case "copyImage":
            guard let file = upload(body, reply) else { return }
            copyImage(file.url, reply: reply)

        case "uploadChunk":
            // (only where WebKit hands the app no request bodies: a piece as base64 text)
            let id = string("upload")
            guard Uploads.isValidID(id), let data = Data(base64Encoded: string("data")) else { return reply(nil, "not a piece of a file") }
            work.async {
                let result = Result { try self.uploads.append(id: id, data: data) }
                DispatchQueue.main.async {
                    switch result {
                    case .success(let total): reply(NSNumber(value: total), nil)
                    case .failure(let error): reply(nil, error.localizedDescription)
                    }
                }
            }

        case "discardUpload":
            uploads.discard(id: string("upload"))
            reply(true, nil)

        case "openExternal":
            let address = string("url")
            if options.isTestMode { externalAsked.append(address) }
            reply(host?.openExternal(address) ?? false, nil)

        default:
            reply(nil, "unknown request: \(op)")
        }
    }

    /// The uploaded file a message names; checks that all of it arrived.
    private func upload(_ body: [String: Any], _ reply: (Any?, String?) -> Void) -> (url: URL, size: Int64)? {
        guard let id = body["upload"] as? String, let file = uploads.take(id: id) else {
            reply(nil, "the file did not arrive")
            return nil
        }
        if let expected = (body["size"] as? NSNumber)?.int64Value, expected != file.size {
            try? FileManager.default.removeItem(at: file.url)
            reply(nil, "the file arrived incomplete: \(file.size) of \(expected) bytes")
            return nil
        }
        return file
    }

    // ------------------------------------------------------------------ save
    /// A name a file can have: nothing of a path in it ("/" and ":" become "-"), nothing hidden, nothing
    /// unprintable, and not too long. A disk counts a name's length in UTF-16 units, with every accent and every part of
    /// a Korean syllable counted by itself, and allows 255. So the cut is made by that measure, between whole
    /// characters, and the ending (".pdf") is kept.
    static func safeFileName(_ name: String, fallback: String = "Untitled") -> String {
        var n = name.replacingOccurrences(of: ":", with: "-").replacingOccurrences(of: "/", with: "-")
        n = String(n.unicodeScalars.filter { $0.value >= 32 && $0.value != 127 })
        n = n.trimmingCharacters(in: .whitespacesAndNewlines)
        while n.hasPrefix(".") { n.removeFirst() }
        guard !n.isEmpty else { return fallback }
        let limit = 200
        func length(_ s: String) -> Int { s.decomposedStringWithCanonicalMapping.utf16.count }
        guard length(n) > limit else { return n }
        let ext = (n as NSString).pathExtension
        let ending = !ext.isEmpty && ext.utf16.count <= 16 ? "." + ext : ""
        var stem = String((ending.isEmpty ? n : String(n.dropLast(ending.count))).prefix(limit))
        while !stem.isEmpty, length(stem) + length(ending) > limit { stem.removeLast() }
        stem = stem.trimmingCharacters(in: .whitespaces)
        return stem.isEmpty ? fallback + ending : stem + ending
    }

    /// The name of a file while it is being written beside its destination. Short, and nothing of the
    /// destination's own name in it: that one may be as long as a name can be.
    static func stagingName() -> String {
        ".folio-\(UUID().uuidString.prefix(8).lowercased()).part"
    }

    private static func posix(_ code: Int32, _ url: URL) -> NSError {
        NSError(domain: NSPOSIXErrorDomain, code: Int(code), userInfo: [NSLocalizedDescriptionKey: String(cString: strerror(code)), NSFilePathErrorKey: url.path])
    }

    /// Put `temp` where `dest` is: there is never a moment with half a file under the final name, and what stood
    /// there before is only replaced by a whole one. On the same disk that is two renames. Onto another disk (a
    /// stick, a drive, a share) the file is first copied to a hidden name beside the destination, piece by
    /// piece; `ticket` can call that off between two pieces, and then nothing is left behind. Any thread.
    static func install(_ temp: URL, at dest: URL, ticket: Saves.Ticket? = nil, saves: Saves? = nil) throws {
        let fm = FileManager.default
        try fm.createDirectory(at: dest.deletingLastPathComponent(), withIntermediateDirectories: true)
        let staging = dest.deletingLastPathComponent().appendingPathComponent(stagingName())
        saves?.writing(staging, true)
        defer { saves?.writing(staging, false) }
        do {
            let forced = saves?.forceCopy == true
            if forced || rename(temp.path, staging.path) != 0 {
                let code = forced ? EXDEV : errno
                guard code == EXDEV else { throw posix(code, dest) }
                clearLeftovers(in: staging.deletingLastPathComponent())
                try copy(temp, to: staging, ticket: ticket, pieceSize: saves?.pieceSize ?? (4 << 20), delay: saves?.pieceDelay ?? 0)
                try? fm.removeItem(at: temp)
            }
            if ticket?.cancelled == true { throw SaveCancelled() }
            if rename(staging.path, dest.path) != 0 { throw posix(errno, dest) }
        } catch {
            try? fm.removeItem(at: staging)
            throw error
        }
    }

    /// What an earlier copy left in this folder because its disk was pulled out half way through. It is hidden, and may be
    /// as large as a library, so nobody else would ever clear it away. (From a day on: another Folio may be writing here.)
    private static func clearLeftovers(in folder: URL) {
        let fm = FileManager.default
        for old in (try? fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey])) ?? [] where Housekeeping.isStagingName(old.lastPathComponent) {
            guard let date = (try? old.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate, Date().timeIntervalSince(date) > 86400 else { continue }
            try? fm.removeItem(at: old)
        }
    }

    private static func copy(_ source: URL, to staging: URL, ticket: Saves.Ticket?, pieceSize: Int, delay: TimeInterval) throws {
        guard FileManager.default.createFile(atPath: staging.path, contents: nil) else {
            throw CocoaError(.fileWriteUnknown, userInfo: [NSFilePathErrorKey: staging.path])
        }
        let input = try FileHandle(forReadingFrom: source)
        defer { try? input.close() }
        let output = try FileHandle(forWritingTo: staging)
        defer { try? output.close() }
        var more = true
        while more {
            if ticket?.cancelled == true { throw SaveCancelled() }
            try autoreleasepool {
                if let data = try input.read(upToCount: max(1, pieceSize)), !data.isEmpty {
                    try output.write(contentsOf: data)
                } else {
                    more = false
                }
            }
            if more, delay > 0 { Thread.sleep(forTimeInterval: delay) }
        }
        try output.synchronize()
    }

    /// Where a file is to go.
    enum Choice {
        case to(URL)
        case cancelled
        /// (not a test: the person is asked)
        case ask
    }

    /// Test modes: no panel is ever shown. The file goes into <out>/saved/; or, when the script has queued an
    /// answer for this panel (h.native('saveOptions', { answers: ['cancel'] })): "cancel", nowhere; "fail", to a
    /// place that cannot be written to, as a full or unplugged disk would be.
    func testChoice(for name: String) -> Choice {
        guard let savedDir else { return .ask }
        let answer = queuedSaveAnswers.isEmpty ? "" : queuedSaveAnswers.removeFirst()
        if answer == "cancel" { return .cancelled }
        if answer == "fail" { return .to(URL(fileURLWithPath: "/dev/null/nowhere", isDirectory: true).appendingPathComponent(Self.safeFileName(name))) }
        return .to(savedDir.appendingPathComponent(Self.safeFileName(name)))
    }

    func noteSaved(_ url: URL) {
        savedFiles.append(url.path)
    }

    /// A save panel for a file called `name`, on the window if there is one. → where to, or nil: cancelled.
    func askWhere(name: String, then: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        let ext = (name as NSString).pathExtension
        if !ext.isEmpty, let type = UTType(filenameExtension: ext) { panel.allowedContentTypes = [type] }
        let done: (NSApplication.ModalResponse) -> Void = { response in then(response == .OK ? panel.url : nil) }
        show(panel, on: host?.window, done)
    }

    private func saveFile(_ temp: URL, suggestedName: String, reply: @escaping (Any?, String?) -> Void) {
        let name = Self.safeFileName(suggestedName)
        let cancelled = {
            try? FileManager.default.removeItem(at: temp)
            reply(["saved": false], nil)
        }
        let finish = { (dest: URL) in
            let ticket = self.saves.begin(dest)
            self.work.async {
                let result = Result { try Self.install(temp, at: dest, ticket: ticket, saves: self.saves) }
                onMain {
                    switch result {
                    case .success:
                        self.noteSaved(dest)
                        reply(["saved": true, "path": dest.path], nil)
                    case .failure(let error):
                        try? FileManager.default.removeItem(at: temp)
                        if error is SaveCancelled { reply(["saved": false, "cancelled": true], nil) } else { reply(nil, "could not save: \(error.localizedDescription)") }
                    }
                    self.saves.end(ticket)
                }
            }
        }
        switch testChoice(for: name) {
        case .to(let dest): finish(dest)
        case .cancelled: cancelled()
        case .ask: askWhere(name: name) { dest in if let dest { finish(dest) } else { cancelled() } }
        }
    }

    // ------------------------------------------------------------------ clipboard
    /// The file itself goes on the clipboard: pasted in Mail, Messages or the Finder it is that file.
    private func copyFile(_ temp: URL, name: String, reply: @escaping (Any?, String?) -> Void) {
        let dest = clipboardDir.appendingPathComponent(UUID().uuidString, isDirectory: true).appendingPathComponent(Self.safeFileName(name, fallback: "File"))
        work.async {
            let result = Result { try Self.install(temp, at: dest) }
            onMain {
                if case .failure(let error) = result {
                    try? FileManager.default.removeItem(at: temp)
                    return reply(nil, "could not copy: \(error.localizedDescription)")
                }
                self.pasteboard.clearContents()
                let ok = self.pasteboard.writeObjects([dest as NSURL])
                if !self.options.isTestMode { UserDefaults.standard.set(self.pasteboard.changeCount, forKey: Self.heldKey) }
                reply(ok, nil)
            }
        }
    }

    /// The picture itself: as PNG (the very bytes, if it came as PNG) and as TIFF, which every Mac app takes.
    private func copyImage(_ temp: URL, reply: @escaping (Any?, String?) -> Void) {
        work.async {
            defer { try? FileManager.default.removeItem(at: temp) }
            guard let data = try? Data(contentsOf: temp, options: .mappedIfSafe), let rep = NSBitmapImageRep(data: data) else {
                return DispatchQueue.main.async { reply(nil, "that is not a picture") }
            }
            let isPNG = data.starts(with: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
            let png = isPNG ? Data(data) : rep.representation(using: .png, properties: [:])
            let tiff = rep.representation(using: .tiff, properties: [.compressionMethod: NSNumber(value: NSBitmapImageRep.TIFFCompression.lzw.rawValue)])
            DispatchQueue.main.async {
                guard let png, let tiff else { return reply(nil, "that picture could not be read") }
                self.pasteboard.clearContents()
                self.pasteboard.declareTypes([.png, .tiff], owner: nil)
                let ok = self.pasteboard.setData(png, forType: .png) && self.pasteboard.setData(tiff, forType: .tiff)
                reply(ok, nil)
            }
        }
    }
}
