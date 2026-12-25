// Folio for macOS: launch arguments.

import Foundation

struct Options {
    /// `--profile NAME`: a library of its own, kept apart from the real one.
    var profile: String?
    /// `--delete-profile NAME`: remove that library and exit.
    var deleteProfile: String?
    /// `--list-profiles`: say which named libraries there are, and exit.
    var listProfiles = false
    /// `--delete-profiles PATTERN`: remove every named library whose name fits (`*` and `?` as in a shell), and exit.
    var deleteProfiles: String?
    /// `--delete-unnamed-profiles`: remove the separate libraries whose name is not on record, and exit.
    var deleteUnnamed = false
    /// `--older-than HOURS`: with the two above, only libraries that were last opened longer ago than this.
    var olderThan: TimeInterval = 3600
    /// `--dry-run`: with the two above, say what would go and delete nothing.
    var dryRun = false
    /// `--web-root PATH`: serve the web app from this folder instead of the copy inside the bundle.
    var webRoot: URL?
    /// `--real-library`: the real library is meant, although this is a development build or serves a checkout.
    var realLibrary = false
    /// `--inspect`: Web Inspector may attach (Safari > Develop).
    var inspect = false
    /// `--verbose`: the page's console goes to stdout.
    var verbose = false
    /// `--run-js FILE`: the scripted driver.
    var runJS: URL?
    /// `--out DIR`: where the driver writes result.json, snapshots and saved files.
    var outDir: URL?
    /// `--selftest DIR`: run the built-in self-test, writing into DIR.
    var selftestDir: URL?
    /// `--show`: run a test with a normal, visible window.
    var show = false
    /// `--timeout SECONDS`: how long a driver script may run.
    var timeout: TimeInterval = 300
    /// `--arg key=value`: handed to the driver script as h.args.
    var scriptArgs: [String: String] = [:]
    /// `--fixtures DIR`: where h.importFixture finds its files.
    var fixturesDir: URL?
    /// `--test-snapshots DIR` (hidden): run the library snapshot at launch against the named profile, into DIR.
    var testSnapshotsRoot: URL?
    /// `--hand-over` (hidden, for tests): should the named library be open in another Folio, the files go to that
    /// one, as they do for the real library, instead of this one giving up.
    var handOver = false
    /// `--hand-over-wait SECONDS` (hidden, for tests): how long a Folio that hands over waits for files to be asked of it.
    var handOverWait: TimeInterval = 0.4
    /// `--accept-files` (hidden, for tests): a test run takes the files another program asks it to open.
    var acceptFiles = false
    /// `--break-offline-rule once|always` (hidden, for tests): the rule that keeps the page off the network fails
    /// to be made, the first time or every time.
    var breakOfflineRule: String?
    /// `--pretend-lockdown quit|locked` (hidden, for tests): the page's view is made as on a Mac in Lockdown Mode.
    /// quit: as for a person, Folio says that it cannot run and does not open (a test ends with status 78).
    /// locked: the page is loaded in that mode all the same, to see what the app says when it does not come up.
    var pretendLockdown: String?
    /// `--start-limit SECONDS` (hidden, for tests): how long a loaded page has to come up before it is said that it did not.
    var startLimit: TimeInterval?
    /// `--check-launch` (hidden, for tests): say which library these arguments would open, or why none, and exit.
    /// Nothing is opened, made or changed.
    var checkLaunch = false
    /// Files named on the command line: opened like files dropped on the Dock icon.
    var files: [URL] = []
    var help = false
    var version = false
    var errors: [String] = []
    /// The only thing wrong: a development build was started without saying which library (from the Finder, most likely).
    var onlyRefused = false

    var isTestMode: Bool { runJS != nil || selftestDir != nil }
    /// Test runs stay out of the way of whoever is at the computer.
    var stealth: Bool { isTestMode && !show }
    var forwardConsole: Bool { verbose || isTestMode }
    /// Does this run open a library at all?
    var opensLibrary: Bool { !help && !version && !isHousekeeping }
    /// One of the commands that look after the separate libraries and then exit.
    var isHousekeeping: Bool { housekeepingAsked || deleteProfile != nil || deleteProfiles != nil || deleteUnnamed || listProfiles }
    /// (one of them was on the command line, even if what came with it was no good)
    private var housekeepingAsked = false

    static let usage = """
    Folio: a bookshelf and reader for your own PDF, EPUB and text files.

    usage: Folio [options] [file ...]

      --profile NAME          use a separate library called NAME (letters, digits, . _ -)
      --delete-profile NAME   delete that library and exit
      --list-profiles         list the separate libraries there are (name, size, last opened) and exit
      --delete-profiles PATTERN [--older-than HOURS] [--dry-run]
                              delete every separate library whose name fits PATTERN (* and ? as in a shell;
                              quote it; it must begin with two letters or digits of the names, so that it
                              cannot mean all of them), unless it is open or was opened in the last HOURS
                              (default 1). With --dry-run: say what would go, delete nothing. Then exit
      --delete-unnamed-profiles [--older-than HOURS] [--dry-run]
                              the same for the separate libraries whose name is not on record
      --web-root PATH         serve the web app from PATH (a checkout) instead of the bundled copy
      --real-library          with --web-root, or in a development build: yes, open the real library
      --inspect               allow Web Inspector to attach
      --verbose               print the page's console to stdout
      --run-js FILE --out DIR run FILE inside the page with the test helper `h`, write DIR/result.json, exit 0 or 1
      --selftest DIR          run the built-in self-test, writing into DIR
      --show                  with a test: use a normal visible window
      --timeout SECONDS       with a test: give up after this long (default 300)
      --arg KEY=VALUE         with a test: passed to the script as h.args.KEY (repeatable)
      --fixtures DIR          with a test: where h.importFixture looks
      --version, --help

    Tests never touch the real library: they require --profile. A development build (what macos/build.sh makes
    unless it installs) and a Folio serving a checkout (--web-root) open the real library only with --real-library.
    """

    static func isValidProfileName(_ name: String) -> Bool {
        guard let first = name.unicodeScalars.first, name.count <= 64 else { return false }
        let alnum = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789")
        let rest = alnum.union(CharacterSet(charactersIn: "._-"))
        return alnum.contains(first) && name.unicodeScalars.allSatisfy { rest.contains($0) }
    }

    /// A pattern for names: what a name may have in it, and * and ?. It begins with two characters that stand
    /// for themselves ("t-*", "selftest-*"): a pattern that could mean every library there is ("*") is not one.
    static func isValidProfilePattern(_ pattern: String) -> Bool {
        let ok = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-*?")
        guard !pattern.isEmpty, pattern.count <= 64, pattern.unicodeScalars.allSatisfy({ ok.contains($0) }) else { return false }
        let head = pattern.prefix(2)
        return head.count == 2 && !head.contains("*") && !head.contains("?") && isValidProfileName(String(head.prefix(1)))
    }

    /// `developmentBuild`: what build.sh stamped into this copy (AppInfo.isDevelopmentBuild).
    static func parse(_ argv: [String], developmentBuild: Bool = false) -> Options {
        var o = Options()
        var i = 1
        func value(_ flag: String) -> String? {
            i += 1
            guard i < argv.count else {
                o.errors.append("\(flag) needs a value")
                return nil
            }
            return argv[i]
        }
        func path(_ flag: String) -> URL? {
            value(flag).map { URL(fileURLWithPath: ($0 as NSString).expandingTildeInPath).standardizedFileURL }
        }
        func profileName(_ flag: String) -> String? {
            guard let v = value(flag) else { return nil }
            guard isValidProfileName(v) else {
                o.errors.append("\(flag): \"\(v)\" is not a usable name (letters, digits, . _ - ; at most 64)")
                return nil
            }
            return v
        }
        func seconds(_ flag: String, unit: TimeInterval = 1, zero: Bool = false) -> TimeInterval? {
            guard let v = value(flag) else { return nil }
            if let t = TimeInterval(v), t.isFinite, t > 0 || (zero && t == 0) { return t * unit }
            o.errors.append("\(flag): \"\(v)\" is not a number\(zero ? "" : " above 0")")
            return nil
        }
        while i < argv.count {
            let a = argv[i]
            switch a {
            case "--profile": o.profile = profileName(a)
            case "--delete-profile":
                o.housekeepingAsked = true
                o.deleteProfile = profileName(a)
            case "--list-profiles": o.listProfiles = true
            case "--delete-profiles":
                o.housekeepingAsked = true
                if let v = value(a) {
                    if isValidProfilePattern(v) { o.deleteProfiles = v } else { o.errors.append("--delete-profiles: \"\(v)\" is not a pattern it takes: letters, digits, . _ - and * ?, beginning with two characters of the names themselves (\"selftest-*\"), so that it cannot mean every library") }
                }
            case "--delete-unnamed-profiles": o.deleteUnnamed = true
            case "--dry-run": o.dryRun = true
            case "--older-than": if let t = seconds(a, unit: 3600, zero: true) { o.olderThan = t }
            case "--web-root": o.webRoot = path(a)
            case "--real-library": o.realLibrary = true
            case "--inspect": o.inspect = true
            case "--verbose": o.verbose = true
            case "--run-js": o.runJS = path(a)
            case "--out": o.outDir = path(a)
            case "--selftest": o.selftestDir = path(a)
            case "--show": o.show = true
            case "--fixtures": o.fixturesDir = path(a)
            case "--test-snapshots": o.testSnapshotsRoot = path(a)
            case "--hand-over": o.handOver = true
            case "--hand-over-wait": if let t = seconds(a) { o.handOverWait = t }
            case "--accept-files": o.acceptFiles = true
            case "--break-offline-rule":
                if let v = value(a) {
                    if v == "once" || v == "always" { o.breakOfflineRule = v } else { o.errors.append("--break-offline-rule wants once or always") }
                }
            case "--pretend-lockdown":
                if let v = value(a) {
                    if ["quit", "locked"].contains(v) { o.pretendLockdown = v } else { o.errors.append("--pretend-lockdown wants quit or locked") }
                }
            case "--start-limit": if let t = seconds(a) { o.startLimit = t }
            case "--check-launch": o.checkLaunch = true
            case "--timeout": if let t = seconds(a) { o.timeout = t }
            case "--arg":
                if let v = value(a) {
                    if let eq = v.firstIndex(of: "="), eq != v.startIndex {
                        o.scriptArgs[String(v[..<eq])] = String(v[v.index(after: eq)...])
                    } else {
                        o.errors.append("--arg wants KEY=VALUE, got \"\(v)\"")
                    }
                }
            case "--help", "-h": o.help = true
            case "--version": o.version = true
            default:
                if a.hasPrefix("--") {
                    o.errors.append("unknown option \(a)")
                } else if a.hasPrefix("-") {
                    // (one dash too few, as in "-profile x", must not end with the real library being opened)
                    if usage.contains("-\(a) ") {
                        o.errors.append("unknown option \(a): it has two dashes")
                        break
                    }
                    // AppKit's and Launch Services' own arguments (-NSSomething YES, -AppleLanguages (en), -psn_0_1234)
                    if !a.hasPrefix("-psn_"), i + 1 < argv.count, !argv[i + 1].hasPrefix("-") { i += 1 }
                } else {
                    o.files.append(URL(fileURLWithPath: (a as NSString).expandingTildeInPath).standardizedFileURL)
                }
            }
            i += 1
        }
        // The commands that delete or list libraries do that and nothing else: with anything that would also open
        // a library on the same line, it is not clear what was meant, and nothing is done.
        if o.isHousekeeping {
            let commands = [o.deleteProfile != nil, o.deleteProfiles != nil, o.deleteUnnamed, o.listProfiles].filter { $0 }.count
            if commands > 1 || o.profile != nil || o.realLibrary || o.isTestMode || o.webRoot != nil || !o.files.isEmpty {
                o.errors.append("--list-profiles, --delete-profile, --delete-profiles and --delete-unnamed-profiles stand alone: one of them, with nothing else that names or opens a library")
            }
        }
        if o.dryRun && o.deleteProfiles == nil && !o.deleteUnnamed { o.errors.append("--dry-run goes with --delete-profiles or --delete-unnamed-profiles") }
        if o.runJS != nil && o.selftestDir != nil { o.errors.append("--run-js and --selftest cannot be combined") }
        if o.runJS != nil && o.outDir == nil { o.errors.append("--run-js needs --out DIR") }
        if o.isTestMode && o.profile == nil { o.errors.append("a test must not run against the real library: add --profile NAME") }
        if o.testSnapshotsRoot != nil && o.profile == nil { o.errors.append("--test-snapshots needs --profile NAME") }
        if !o.isTestMode && (o.show || !o.scriptArgs.isEmpty) { o.errors.append("--show and --arg only make sense with --run-js or --selftest") }
        if o.realLibrary && o.profile != nil { o.errors.append("--real-library and --profile contradict each other") }
        if (o.handOver || o.acceptFiles || o.breakOfflineRule != nil || o.pretendLockdown != nil || o.startLimit != nil) && o.profile == nil {
            o.errors.append("--hand-over, --accept-files, --break-offline-rule, --pretend-lockdown and --start-limit are for tests: they need --profile NAME")
        }
        // The real library is somebody's books and everything written in them. Code that is being worked on gets
        // near it only when that is said in so many words.
        if o.opensLibrary && o.profile == nil && !o.realLibrary && !o.isTestMode {
            let before = o.errors.count
            if o.webRoot != nil {
                o.errors.append("--web-root runs the checkout's code: give it a library of its own (--profile NAME), or add --real-library if the real one is meant")
            } else if developmentBuild {
                o.errors.append("this is a development build of Folio (made by macos/build.sh): it does not open the real library unless told to. Add --profile NAME for a library of its own, or --real-library; the Folio for everyday use is the one in Applications (macos/build.sh --install)")
                o.onlyRefused = before == 0
            }
        }
        return o
    }
}
