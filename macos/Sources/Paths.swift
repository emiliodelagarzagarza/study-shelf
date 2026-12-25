// Folio for macOS: where things live on disk, and the libraries ("profiles") kept apart from one another.

import Foundation
import CryptoKit
import WebKit

/// Onto the main thread, also while the app is waiting inside a run loop of its own (quitting, a panel): blocks
/// sent to the main dispatch queue do not arrive there when the wait itself was begun from such a block; what is
/// handed to the run loop does.
func onMain(_ block: @escaping () -> Void) {
    RunLoop.main.perform(inModes: [.common], block: block)
    CFRunLoopWakeUp(CFRunLoopGetMain())
}

/// After `seconds` on the main thread, on a timer of the run loop (see onMain for why not the dispatch queue).
@discardableResult
func after(_ seconds: TimeInterval, _ block: @escaping () -> Void) -> Timer {
    let timer = Timer(timeInterval: max(0, seconds), repeats: false) { _ in block() }
    RunLoop.main.add(timer, forMode: .common)
    return timer
}

enum AppInfo {
    static let bundleID: String = Bundle.main.bundleIdentifier ?? "local.folio.reader"
    static var version: String { (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0" }
    static var build: String { (Bundle.main.infoDictionary?["CFBundleVersion"] as? String) ?? "0" }

    /// What build.sh made this copy for (Info.plist: FolioBuildKind). A development build is for working on Folio:
    /// it has a library of its own for every run (--profile), opens the real one only when told to
    /// (--real-library), and offers itself to the Finder for no kind of file. What build.sh --install puts into
    /// /Applications is a release. An Info.plist that says nothing counts as a release: the Folio someone uses
    /// must never be kept from its library by a missing word.
    static var isDevelopmentBuild: Bool { (Bundle.main.infoDictionary?["FolioBuildKind"] as? String) == "development" }
    static var buildKind: String { isDevelopmentBuild ? "development" : "release" }
}

enum Paths {
    static var library: URL {
        FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library", isDirectory: true)
    }

    /// ~/Library/Caches/local.folio.reader : things that can be made again (clipboard files, uploads on their way).
    static var caches: URL {
        library.appendingPathComponent("Caches", isDirectory: true).appendingPathComponent(AppInfo.bundleID, isDirectory: true)
    }

    /// ~/Library/Application Support/Folio
    static var appSupport: URL {
        library.appendingPathComponent("Application Support", isDirectory: true).appendingPathComponent("Folio", isDirectory: true)
    }

    /// ~/Library/Application Support/Folio/Snapshots
    static var snapshots: URL { appSupport.appendingPathComponent("Snapshots", isDirectory: true) }

    /// ~/Library/WebKit/local.folio.reader : WebKit keeps every library of this app under it.
    static var webKit: URL {
        library.appendingPathComponent("WebKit", isDirectory: true).appendingPathComponent(AppInfo.bundleID, isDirectory: true)
    }

    /// This run's own folder under the caches folder, for files on their way (uploads, downloads, a test's
    /// clipboard): Run-<process id>, or Test-<process id> for a test. It goes when the app quits; what a run that
    /// crashed or was killed left behind is removed at a later launch (Housekeeping.sweepRuns).
    static func run(test: Bool) -> URL {
        caches.appendingPathComponent("\(test ? "Test" : "Run")-\(ProcessInfo.processInfo.processIdentifier)", isDirectory: true)
    }

    @discardableResult
    static func ensure(_ dir: URL) -> URL {
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }
}

/// A library. The real one is WebKit's default persistent store; a named one is a store of its own, found by a
/// UUID made from the name, so the same name always opens the same library and can never open the real one.
enum Profile {
    static func uuid(for name: String) -> UUID {
        let digest = SHA256.hash(data: Data(("local.folio.reader.profile\u{0}" + name).utf8))
        var b = Array(digest.prefix(16))
        b[6] = (b[6] & 0x0f) | 0x50 // (version 5: made from a name)
        b[8] = (b[8] & 0x3f) | 0x80
        return UUID(uuid: (b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]))
    }

    static func dataStore(for name: String?) -> WKWebsiteDataStore {
        let store = name.map { WKWebsiteDataStore(forIdentifier: uuid(for: $0)) } ?? .default()
        // (in this order: the mark only counts if it is made before anything else is asked of the store)
        persist(store)
        keepForGood(store)
        return store
    }

    /// Whether folio://app was marked for WebKit as a site whose storage is kept (see persist).
    private(set) static var storageMarked = false

    /// WebKit sorts what sites store into "best effort" (it may throw the least recently used site's away when
    /// all sites together outgrow their share of the disk) and "persistent" (never). A page asks for the second
    /// with navigator.storage.persist(); WebKit says yes only for a site its app has marked, which is what Safari
    /// does for a web app added to the Dock. This is that mark, for folio://app.
    ///
    /// Measured on macOS 26, and the reason this is only a second line of defence: WebKit honours the mark only
    /// while its tracking prevention is on. Folio switches that off (keepForGood, below), because its rule of
    /// deleting everything after seven days without a click is the one real danger to a library; with it off,
    /// persist() answers false whatever is marked, and the library counts as "best effort". That costs nothing
    /// here: this store holds one site, the one that is open, and it cannot outgrow the disk's share against
    /// itself. The mark is for a WebKit where tracking prevention cannot be switched off: there it has to be made
    /// before anything else is asked of the store (made later it does not count), and the page gets true from
    /// persisted() from the first persist() it asks once it has stored something (shim.js asks).
    /// Not part of the public interface, so asked for only where it exists.
    private static func persist(_ store: WKWebsiteDataStore) {
        let setter = Selector(("_setPersistedSites:"))
        guard store.responds(to: setter), let site = URL(string: SchemeHandler.origin + "/") else { return }
        store.perform(setter, with: NSSet(object: site as NSURL))
        storageMarked = true
    }

    /// Whether WebKit's tracking prevention is off for the library in use (see keepForGood).
    private(set) static var trackingPreventionOff = false

    /// WebKit's tracking prevention deletes everything a site has stored (IndexedDB and localStorage: here, the
    /// whole library) once the site has gone seven days of use without a click or a key press in it. That rule is
    /// made for web sites in a browser. This page never reaches the network (WebHost: the offline rule), so there
    /// is nothing to track and nothing to prevent, and the rule could only ever cost a library. WebKit has a switch
    /// for it per data store, the one Safari's "Prevent cross-site tracking" setting uses; it is not part of the
    /// public interface, so it is asked for only where it exists.
    private static func keepForGood(_ store: WKWebsiteDataStore) {
        let setter = Selector(("_setResourceLoadStatisticsEnabled:"))
        guard store.responds(to: setter), let implementation = store.method(for: setter) else { return }
        typealias Setter = @convention(c) (AnyObject, Selector, Bool) -> Void
        unsafeBitCast(implementation, to: Setter.self)(store, setter, false)
        let getter = Selector(("_resourceLoadStatisticsEnabled"))
        guard store.responds(to: getter), let read = store.method(for: getter) else { return }
        typealias Getter = @convention(c) (AnyObject, Selector) -> Bool
        trackingPreventionOff = !unsafeBitCast(read, to: Getter.self)(store, getter)
    }

    /// The folder WebKit keeps a library in (found by looking, on macOS 26; see the README):
    ///   the real one   ~/Library/WebKit/local.folio.reader/WebsiteData
    ///   a named one    ~/Library/WebKit/local.folio.reader/WebsiteDataStore/<uuid, in small letters>
    /// The books and everything else the page stores (IndexedDB, localStorage) are in there under
    /// Default/<hash>/<hash>/ (the real one) or Origins/<hash>/<hash>/ (a named one).
    static func dataDirectory(for name: String?) -> URL {
        guard let name else { return Paths.webKit.appendingPathComponent("WebsiteData", isDirectory: true) }
        return Paths.webKit
            .appendingPathComponent("WebsiteDataStore", isDirectory: true)
            .appendingPathComponent(uuid(for: name).uuidString.lowercased(), isDirectory: true)
    }

    /// How much room there is on the disk a library lies on, in bytes. nil: that cannot be told.
    static func room(for name: String?) -> Int64? {
        // (a URL keeps what it was asked once: so it is asked of a new one each time)
        let dir = URL(fileURLWithPath: dataDirectory(for: name).path)
        return (try? dir.resourceValues(forKeys: [.volumeAvailableCapacityKey]))?.volumeAvailableCapacity.map(Int64.init)
    }

    /// Can something be written on the disk a library lies on? What a disk says it has left is no answer when that is little
    /// (APFS keeps some of it back: a full one says it has 30 MB). So then a small file is written beside the library and
    /// taken away again. false only when there is no room; whatever else is wrong, WebKit meets and names itself.
    static func hasRoom(for name: String?) -> Bool {
        if let room = room(for: name), room > 2_000_000_000 { return true }
        let dir = dataDirectory(for: name)
        let place = FileManager.default.fileExists(atPath: dir.path) ? dir : Paths.ensure(Paths.webKit)
        let file = place.appendingPathComponent(".room").path
        let fd = open(file, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0o600)
        guard fd >= 0 else { return errno != ENOSPC && errno != EDQUOT }
        defer {
            close(fd)
            unlink(file)
        }
        let bytes = [UInt8](repeating: 1, count: 1 << 20)
        return write(fd, bytes, bytes.count) == bytes.count && fsync(fd) == 0
    }

    /// Settings of the shell itself (the window's colour before the page has drawn) are kept per library.
    static func defaultsKey(_ key: String, profile: String?) -> String {
        profile.map { "profile.\($0).\(key)" } ?? key
    }

    /// Under which name AppKit remembers where the window stood: every library has its own, so that a named
    /// library, opened in a window, never moves the real one's.
    static func frameName(for profile: String?) -> String {
        profile.map { "FolioMainWindow.\($0)" } ?? "FolioMainWindow"
    }
}

/// One Folio at a time per library: two of them writing to the same database would each believe they knew what is
/// in it. Whoever starts takes a lock that lasts exactly as long as the process does (flock: the system lets go
/// of it when the process ends, however it ends). The lock is a file named after the library, with the process
/// id of whoever holds it inside.
enum LibraryLock {
    /// What this process holds (kept open on purpose).
    private static var held: [String: Int32] = [:]

    static var folder: URL { Paths.ensure(Paths.appSupport.appendingPathComponent("Locks", isDirectory: true)) }

    static func url(for profile: String?) -> URL {
        folder.appendingPathComponent(profile.map { "profile-\($0).lock" } ?? "library.lock")
    }

    private static func pid(in fd: Int32) -> pid_t {
        var buffer = [UInt8](repeating: 0, count: 32)
        let n = pread(fd, &buffer, 31, 0)
        let text = String(decoding: buffer.prefix(max(0, n)), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        return pid_t(text) ?? 0
    }

    /// nil: the library is this process's now. Otherwise the process id of the Folio that has it open (0: not known).
    static func take(for profile: String?) -> pid_t? {
        let key = profile ?? ""
        if held[key] != nil { return nil }
        let fd = open(url(for: profile).path, O_RDWR | O_CREAT | O_CLOEXEC, 0o644)
        guard fd >= 0 else { return nil } // (no lock to be had: better to start than to refuse)
        if flock(fd, LOCK_EX | LOCK_NB) != 0 {
            let holder = pid(in: fd)
            close(fd)
            return holder
        }
        _ = ftruncate(fd, 0)
        let text = Array("\(getpid())\n".utf8)
        _ = pwrite(fd, text, text.count, 0)
        held[key] = fd
        return nil
    }

    /// The Folio that has the library open now, if one does. Nothing is taken, not even for a moment (a Folio
    /// that starts at that moment would find its library locked): the file names a process, and that process
    /// is looked for.
    static func holder(of profile: String?) -> pid_t? {
        let fd = open(url(for: profile).path, O_RDONLY | O_CLOEXEC)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        let holder = pid(in: fd)
        return holder != getpid() && Housekeeping.isFolio(holder) ? holder : nil
    }

    /// When the library was last opened: the lock is written anew at every launch.
    static func lastOpened(_ profile: String?) -> Date? {
        (try? url(for: profile).resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
    }

    /// Let go of it (the library has been deleted, or was only looked at).
    static func release(_ profile: String?) {
        if let fd = held.removeValue(forKey: profile ?? "") { close(fd) }
    }

    /// The library is gone: so is its lock.
    static func forget(_ profile: String?) {
        try? FileManager.default.removeItem(at: url(for: profile))
        release(profile)
    }

    /// The names of the libraries that have a lock file: every named library that was ever opened and not deleted.
    static func knownProfiles() -> [String] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        return names.compactMap { name -> String? in
            guard name.hasPrefix("profile-"), name.hasSuffix(".lock") else { return nil }
            let profile = String(name.dropFirst(8).dropLast(5))
            return Options.isValidProfileName(profile) ? profile : nil
        }.sorted()
    }
}
