// Folio for macOS: a native window around the Folio web app (the repository's index.html, js/, css/ …), which is
// served to a WKWebView from inside the app bundle under folio://app/ . No server, no network.
//
//   main.swift           launch: arguments, the libraries' housekeeping, the daily snapshot, then the app
//   Options.swift        the arguments
//   Paths.swift          where things live on disk; libraries ("profiles"); one Folio per library
//   Housekeeping.swift   what crashed runs left behind; listing and deleting named libraries
//   Snapshots.swift      the daily copy of the library
//   SchemeHandler.swift  folio://app/…
//   WebHost.swift        the web view and what WebKit asks of its owner
//   Bridge.swift         window.folioNative: what the page can ask of the app; files on their way to their place
//   AppDelegate.swift    the window, the menu bar, files from the Finder, quitting
//   TestDriver.swift     --run-js and --selftest

import AppKit
import WebKit

setvbuf(stdout, nil, _IOLBF, 0)

let options = Options.parse(CommandLine.arguments, developmentBuild: AppInfo.isDevelopmentBuild)

func complain(_ text: String) {
    FileHandle.standardError.write(Data((text + "\n").utf8))
}

/// Was this process started by the Finder, the Dock or `open`, where nobody reads what it prints?
func startedFromTheFinder() -> Bool {
    getppid() == 1 && ProcessInfo.processInfo.environment["__CFBundleIdentifier"] == AppInfo.bundleID
}

if options.help {
    print(Options.usage)
    exit(0)
}
if options.version {
    print("Folio \(AppInfo.version) (\(AppInfo.build))\(AppInfo.isDevelopmentBuild ? ", development build" : "")")
    exit(0)
}
if options.checkLaunch {
    // (for tests: what would be opened, said without opening it)
    for error in options.errors { complain("Folio: \(error)") }
    let what = !options.errors.isEmpty ? "nothing" : !options.opensLibrary ? "no library" : options.profile.map { "the library \"\($0)\"" } ?? "the real library"
    print("would open: \(what) (\(AppInfo.buildKind) build)")
    if options.errors.isEmpty, options.opensLibrary { print("its folder: \(Profile.dataDirectory(for: options.profile).path)") }
    exit(options.errors.isEmpty ? 0 : 64)
}
if !options.errors.isEmpty {
    for error in options.errors { complain("Folio: \(error)") }
    complain("(Folio --help lists the options)")
    if options.onlyRefused, startedFromTheFinder() {
        // A development build, double-clicked: said where it can be read. The panel goes by itself after half a
        // minute, so that nothing is left running when nobody is there.
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let alert = NSAlert()
        alert.messageText = "This copy of Study Shelf is for working on Study Shelf."
        alert.informativeText = "It does not open your library. The Study Shelf for everyday use is the one in the Applications folder."
        alert.addButton(withTitle: "OK")
        after(30) { NSApp.abortModal() }
        app.activate()
        alert.runModal()
    }
    exit(64)
}

UserDefaults.standard.register(defaults: [
    // A file named on the command line is not "a document to open" in AppKit's sense: Options has them already.
    "NSTreatUnknownArgumentsAsOpen": "NO",
    "NSQuitAlwaysKeepsWindows": false,
    // What is typed into a note or a search field stays as typed: no curly quotes for straight ones, no long dash
    // for two hyphens (WebKit asks these two before it asks the system's setting). Whoever wants them has them
    // under the field's own menu, Substitutions.
    "WebAutomaticQuoteSubstitutionEnabled": false,
    "WebAutomaticDashSubstitutionEnabled": false,
])

// --list-profiles: the named libraries there are, and nothing else happens.
if options.listProfiles {
    print(Housekeeping.list())
    exit(0)
}

// --delete-profiles PATTERN, --delete-unnamed-profiles: those libraries go that nobody uses.
if options.deleteProfiles != nil || options.deleteUnnamed {
    Housekeeping.deleteMatching(options.deleteProfiles, olderThan: options.olderThan, dryRun: options.dryRun) { exit($0) }
    RunLoop.main.run()
    exit(1)
}

// --delete-profile NAME: that library goes, and nothing else happens.
if let name = options.deleteProfile {
    if let holder = LibraryLock.take(for: name) {
        complain("Folio: the library \"\(name)\" is open in another Folio (process \(holder)); nothing was deleted")
        exit(1)
    }
    let dir = Profile.dataDirectory(for: name)
    let library = Housekeeping.Library(name: name, identifier: Profile.uuid(for: name), folder: dir, onDisk: FileManager.default.fileExists(atPath: dir.path), lastOpened: nil, holder: nil)
    var finished = false
    Housekeeping.delete(library) { error in
        finished = true
        if let error {
            complain("Folio: could not delete the library \"\(name)\": \(error)")
            exit(1)
        }
        print("deleted the library \"\(name)\" (\(dir.path))")
        exit(0)
    }
    after(20) {
        if !finished {
            complain("Folio: deleting the library \"\(name)\" got no answer from WebKit")
            exit(1)
        }
    }
    RunLoop.main.run()
    exit(1)
}

// One Folio at a time per library (Paths.swift: LibraryLock).
if let holder = LibraryLock.take(for: options.profile) {
    if let profile = options.profile, !options.handOver {
        complain("Folio: the library \"\(profile)\" is open in another Folio (process \(holder))")
        exit(75)
    }
    // The library is open already: that Folio comes to the front and gets the files; this one is not needed.
    // The files it was started for come two ways: named on the command line, or, from the Finder (a double click,
    // Open With, a drop on the icon), as a request that only arrives once the app is running. So it runs, for a moment.
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    let handOver = HandOver(to: holder, options: options)
    app.delegate = handOver
    app.run()
    exit(75)
}

// What runs that crashed or were killed left behind (Housekeeping.swift).
for gone in Housekeeping.sweepRuns() where options.verbose { print("[folio] removed what a run left behind: \(gone)") }

// The snapshot of the library, once a day and before a new version first opens it: before WebKit has opened anything of
// it. Only the real library gets one;
// a test can ask for the same against its own library (--test-snapshots DIR).
var snapshotReport: SnapshotReport?
if options.profile == nil {
    snapshotReport = Snapshots.run(source: Profile.dataDirectory(for: nil), root: Paths.snapshots, build: AppInfo.build)
} else if let root = options.testSnapshotsRoot, let profile = options.profile {
    snapshotReport = Snapshots.run(source: Profile.dataDirectory(for: profile), root: root, build: AppInfo.build)
}
if let report = snapshotReport, let error = report.error { complain("Folio: library snapshot: \(error)") }
if let report = snapshotReport, !report.ahead.isEmpty {
    complain("Folio: library snapshot: left alone, because dated in the future: \(report.ahead.joined(separator: ", "))")
}

let app = FolioApp.shared
// A test keeps out of the way: no Dock icon, never the active app.
app.setActivationPolicy(options.stealth ? .accessory : .regular)
let delegate = AppDelegate(options: options, snapshotReport: snapshotReport)
app.delegate = delegate
app.run()

/// The library is open in another Folio. This one only passes on the files it was asked to open, brings the other
/// to the front, and leaves.
///
/// The files go from one Folio to the other by a note that only the two understand (a distributed notification
/// that carries the paths and is named for the one process it is meant for), and the other says that it has
/// them. Not by the "open these documents" request the Finder itself makes: macOS lets one app send that to
/// another only once the person has agreed to "Folio wants to control Folio", and that question is not one to
/// put on the screen for opening a book. (Found by asking macOS whether it would ask: it would.)
/// A Folio that does not answer (an older one, from before this was built) is reached through Launch Services
/// instead, which makes the Finder's request itself: possible only when that Folio is another copy on disk than
/// this one, since Launch Services finds an app by where it lies.
final class HandOver: NSObject, NSApplicationDelegate {
    /// The note for the Folio with a given process id, and its answer (whose object is the note's token).
    static func noteName(for pid: pid_t) -> Notification.Name { Notification.Name("\(AppInfo.bundleID).open.\(pid)") }
    static let answerName = Notification.Name("\(AppInfo.bundleID).opened")

    private let holder: pid_t
    private let options: Options
    private var files: [URL]
    private var delivering = false
    private var answered = false

    init(to holder: pid_t, options: Options) {
        self.holder = holder
        self.options = options
        self.files = options.files
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard !delivering else { return }
        files += urls.filter { $0.isFileURL }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // (what the Finder asked for has arrived by now; a moment more, for what is sent just after)
        after(options.handOverWait) { [self] in deliver() }
    }

    private func finish(_ status: Int32) -> Never {
        // (a test's Folio is never brought to the front)
        if !options.handOver, let running = NSRunningApplication(processIdentifier: holder) { running.activate(options: [.activateAllWindows]) }
        exit(status)
    }

    private func deliver() {
        delivering = true
        var seen = Set<String>()
        // (each once, and only what is there: the number said below is the number that arrives)
        let unique = files.map { $0.standardizedFileURL }.filter { seen.insert($0.path).inserted && FileManager.default.fileExists(atPath: $0.path) }
        guard holder > 0, Housekeeping.isFolio(holder) else {
            complain("Folio: the library is open in another Folio (process \(holder)), which could not be reached")
            exit(75)
        }
        if unique.isEmpty { finish(0) }

        let token = UUID().uuidString
        let center = DistributedNotificationCenter.default()
        center.addObserver(forName: Self.answerName, object: token, queue: .main) { [self] _ in
            guard !answered else { return }
            answered = true
            if options.handOver { print("handed \(unique.count) to process \(holder)") }
            finish(0)
        }
        center.postNotificationName(Self.noteName(for: holder), object: nil, userInfo: ["token": token, "paths": unique.map { $0.path }], deliverImmediately: true)
        after(2.5) { [self] in
            guard !answered else { return }
            answered = true
            unanswered(unique)
        }
    }

    /// The other Folio said nothing: an older one. Through Launch Services then, if that can tell the two apart.
    private func unanswered(_ urls: [URL]) {
        let running = NSRunningApplication(processIdentifier: holder)
        guard !options.handOver, let bundle = running?.bundleURL, bundle.standardizedFileURL != Bundle.main.bundleURL.standardizedFileURL else {
            complain("Folio: the other Folio (process \(holder)) did not take the files")
            finish(76)
        }
        NSWorkspace.shared.open(urls, withApplicationAt: bundle, configuration: NSWorkspace.OpenConfiguration()) { [self] _, error in
            if let error { complain("Folio: the other Folio did not take the files: \(error.localizedDescription)") }
            onMain { self.finish(error == nil ? 0 : 76) }
        }
        after(6) { [self] in finish(76) }
    }
}
