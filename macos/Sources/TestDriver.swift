// Folio for macOS: the scripted driver: `--run-js file.js --out dir` (and `--selftest dir`, which is the same with
// the built-in script). Once the page is up and has drawn, the file runs inside it as the body of an async function
// with a helper `h` (Resources/driver.js); what it returns goes to dir/result.json and the app exits 0 or 1.
//
// The helper's native half is here: pictures of the web view, real key and mouse events (NSEvents handed to the web
// view, which is how AppKit would deliver them), and a set of test-only operations behind h.native(op, args).

import AppKit
import CryptoKit
import JavaScriptCore
import Network
import WebKit

final class TestDriver: NSObject, WKScriptMessageHandlerWithReply {
    static let handlerName = "folioTest"
    typealias Reply = (Any?, String?) -> Void

    unowned let app: AppDelegate
    let host: WebHost
    let options: Options
    let outDir: URL
    /// The script is at work (a reload would end it).
    private(set) var running = false
    private var begun = false
    private var finished = false
    private var console: [[String: Any]] = []
    private let startedAt = Date()
    private var eventNumber = 0
    private var buttonsDown: Set<Int> = []
    private var dragNumber = 0
    private var dragBoards: [NSPasteboard] = []
    /// h.native('quit'): the script asked for the app to leave as it does for a person.
    private var quitAsked: (by: String, value: Any?)?
    /// h.native('crashPage'): when the page's process was ended (first), how often it is to be ended in all, how
    /// often it has been, and whether the app gave up starting it again on the way.
    private var crashedAt: Date?
    private var crashesWanted = 1
    private var crashesDone = 0
    private var gaveUpAt: Date?
    /// Checks made here and not by the script (after the script has gone down with its page): [{ check, pass, detail }].
    private var nativeChecks: [[String: Any]] = []
    /// h.native('netProbe'): a listener on this Mac itself that counts who connects to it.
    private var probe: NWListener?
    private var probeConnections = 0

    init(app: AppDelegate, host: WebHost, options: Options, outDir: URL) {
        self.app = app
        self.host = host
        self.options = options
        self.outDir = outDir
        super.init()
        let fm = FileManager.default
        try? fm.createDirectory(at: outDir, withIntermediateDirectories: true)
        // (what an earlier run left here would be taken for this one's)
        try? fm.removeItem(at: outDir.appendingPathComponent("result.json"))
        try? fm.removeItem(at: outDir.appendingPathComponent("saved", isDirectory: true))
        host.addHandler(self, name: Self.handlerName)
        host.addScript(WebHost.resource("driver", "js", options: options))
        Self.takeOverButtons()
        after(options.timeout) { [weak self] in
            guard let self, !self.finished else { return }
            self.finish(ok: false, value: nil, error: ["message": "timed out after \(Int(self.options.timeout)) s" + (self.begun ? "" : " (the page never came up)"), "stack": ""])
        }
    }

    /// A check made on this side: printed like the script's own, and kept for result.json.
    @discardableResult
    private func check(_ name: String, _ pass: Bool, _ detail: String = "") -> Bool {
        nativeChecks.append(["check": name, "pass": pass, "detail": detail])
        print("[test] \(pass ? "PASS" : "FAIL")  \(name)\(detail.isEmpty ? "" : ":  " + detail)")
        return pass
    }

    /// The rule that keeps the page off the network could not be made: nothing was loaded, and the run is over.
    func pageCannotStart(_ why: String) {
        guard !finished else { return }
        record(ok: false, value: ["pageLoaded": false, "why": why] as [String: Any], error: ["message": "the page was not loaded: the offline rule could not be made (\(why))", "stack": ""])
        app.leave(status: 78)
    }

    /// The page was loaded and did not come up in the time it has: the run is over, and says why.
    func pageDidNotStart(_ why: String, _ found: [String: Any]) {
        guard !finished, !begun else { return }
        finish(ok: false, value: ["pageUp": false, "why": why, "found": found] as [String: Any], error: ["message": "the page did not start: \(why)", "stack": ""])
    }

    /// The app stopped starting the page again (the fourth crash within a minute).
    func pageGaveUp() {
        gaveUpAt = Date()
    }

    /// Which mouse buttons the script holds down (bit 0 left, 1 right, 2 the third).
    private static var heldButtons = 0

    /// WebKit does not read from a mouse event which buttons are down: it asks NSEvent which ones are down at this
    /// moment on the real mouse. For a script's events that would always be "none", and the page would take a drag
    /// for the mouse merely passing over. So in a test NSEvent answers with what the script holds.
    private static func takeOverButtons() {
        guard let method = class_getClassMethod(NSEvent.self, #selector(getter: NSEvent.pressedMouseButtons)) else { return }
        let answer: @convention(block) (AnyObject) -> Int = { _ in TestDriver.heldButtons }
        method_setImplementation(method, imp_implementationWithBlock(answer))
    }

    /// When the run is over: what it put on pasteboards of its own goes.
    func endTest() {
        for board in dragBoards { board.releaseGlobally() }
        dragBoards = []
        probe?.cancel()
        probe = nil
    }

    func noteConsole(level: String, text: String) {
        console.append(["level": level, "text": text, "t": (Date().timeIntervalSince(startedAt) * 1000).rounded() / 1000])
    }

    // ------------------------------------------------------------------ where things are
    /// The checkout this app was built in, if it still stands where it was built (macos/build.noindex/Study Shelf.app).
    private var checkout: URL? {
        if let root = options.webRoot { return root }
        let macos = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
        return FileManager.default.fileExists(atPath: macos.appendingPathComponent("tests/selftest.js").path) ? macos.deletingLastPathComponent() : nil
    }

    /// From the checkout if there is one (an edit shows without building again), else the copy inside the bundle.
    private func testFile(_ name: String) -> URL {
        if let checkout {
            let url = checkout.appendingPathComponent("macos/tests/\(name)")
            if FileManager.default.fileExists(atPath: url.path) { return url }
        }
        return (Bundle.main.resourceURL ?? Bundle.main.bundleURL).appendingPathComponent("tests/\(name)")
    }

    var fixturesDir: URL { options.fixturesDir ?? testFile("fixtures") }
    private var scriptURL: URL { options.runJS ?? testFile("selftest.js") }

    // ------------------------------------------------------------------ the script
    func pageReady() {
        if begun {
            // The page came up a second time during the run: after h.native('crashPage') that is what the run was for.
            guard !finished else { return }
            if let crashedAt {
                if crashesDone < crashesWanted {
                    after(0.3) { [weak self] in self?.crashAgain() }
                } else {
                    recovered(since: crashedAt)
                }
            }
            return
        }
        begun = true
        let url = scriptURL
        guard let source = try? String(contentsOf: url, encoding: .utf8) else {
            return finish(ok: false, value: nil, error: ["message": "cannot read the script \(url.path)", "stack": ""])
        }
        running = true
        // A slip of the pen in the script is found first, and said with its line: WebKit, asked to run a text that
        // is not a program, names no line at all.
        if let slip = Self.slip(in: source) { return finish(ok: false, value: nil, error: slip) }
        run(source)
    }

    /// Is the script a program at all? Asked of JavaScriptCore here in the app, which reads it and runs nothing.
    /// (Not of the page: making a function out of a text there is what a page's content security policy forbids,
    /// and a page may have one. What the app itself hands the page to run, as in run(_:), is not the page's to
    /// forbid.) → nil, or what is wrong and on which of the script's own lines.
    static func slip(in source: String) -> [String: Any]? {
        guard let context = JSContext() else { return nil }
        // (the script begins on the wrapper's first line, as it does when it runs: the line is the file's own)
        let text = JSStringCreateWithCFString("(async function (h) { \(source)\n})" as CFString)
        defer { JSStringRelease(text) }
        var thrown: JSValueRef?
        if JSCheckScriptSyntax(context.jsGlobalContextRef, text, nil, 1, &thrown) { return nil }
        guard let thrown, let error = JSValue(jsValueRef: thrown, in: context) else {
            return ["message": "SyntaxError: the script is not a program", "line": NSNull(), "stack": ""]
        }
        let message = error.objectForKeyedSubscript("message")?.toString() ?? "?"
        let line = error.objectForKeyedSubscript("line")
        return ["message": "SyntaxError: \(message)", "line": line?.isNumber == true ? Int(line!.toInt32()) as Any : NSNull(), "stack": ""]
    }

    private func run(_ source: String) {
        // (the script begins on the wrapper's first line, so the line numbers in an error are the file's own)
        let body = "const h = window.__folioTestHelper; await h.__init(); try { const __value = await (async () => { " + source + """

        })();
          return JSON.stringify({ ok: true, value: __value === undefined ? null : __value });
        } catch (e) {
          return JSON.stringify({ ok: false, error: { message: String((e && e.message) || e), stack: String((e && e.stack) || ''), line: (e && e.line) || null, column: (e && e.column) || null } });
        }
        """
        host.webView.callAsyncJavaScript(body, arguments: [:], in: nil, in: .page) { [weak self] result in
            guard let self else { return }
            self.running = false
            // The script went down with the page (crashPage), or handed the ending of the run to the app (quit):
            // what becomes of its own last line no longer matters. (A script that waits for ever is told by WebKit,
            // sooner or later, that nobody can answer it any more: that would arrive here as a failure.)
            if self.crashedAt != nil || self.quitAsked != nil { return }
            switch result {
            case .failure(let error):
                let info = (error as NSError).userInfo
                var message = (info["WKJavaScriptExceptionMessage"] as? String) ?? error.localizedDescription
                if message.contains("no longer reachable") { message += " (the script waits for something that can never happen: a promise nobody holds on to)" }
                self.finish(ok: false, value: nil, error: ["message": message, "stack": ""])
            case .success(let any):
                guard let text = any as? String, let data = text.data(using: .utf8),
                      let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
                else { return self.finish(ok: false, value: nil, error: ["message": "the script's result could not be read", "stack": ""]) }
                if parsed["ok"] as? Bool == true {
                    let value = parsed["value"]
                    // a script may say itself that it failed: return { ok: false, … }
                    let failed = ((value as? [String: Any])?["ok"] as? Bool) == false
                    self.finish(ok: !failed, value: value, error: nil)
                } else {
                    self.finish(ok: false, value: nil, error: parsed["error"] as? [String: Any])
                }
            }
        }
    }

    private func finish(ok: Bool, value: Any?, error: [String: Any]?) {
        guard !finished else { return }
        record(ok: ok, value: value, error: error)
        app.leave(status: ok ? 0 : 1)
    }

    /// The app is quitting, and the page has been asked to save (AppDelegate.applicationShouldTerminate). If the
    /// script asked for that (h.native('quit')) the run went well; if it was still at work, it failed. → exit status
    /// `notes`: how the leave-taking went (flushed; waitedForSaves, savesCancelled: the files' names).
    func appIsQuitting(savedInMilliseconds ms: Double, notes: [String: Any] = [:]) -> Int32 {
        guard !finished else { return 0 }
        if let asked = quitAsked {
            // what the script handed in is the result, with a note of how the app left; { ok: false } there fails the run
            var how: [String: Any] = ["by": asked.by, "savedInMilliseconds": ms]
            how.merge(notes) { a, _ in a }
            var value: [String: Any] = ["quit": how, "value": asked.value ?? NSNull()]
            if var given = asked.value as? [String: Any] {
                given["quit"] = how
                value = given
            }
            var failed = (value["ok"] as? Bool) == false
            if asked.by == "key" {
                // (the page was kept busy on purpose: Command-Q does not wait for it to answer)
                let waited = Date().timeIntervalSince(quitAskedAt) * 1000
                if !check("quit: Command-Q ends the app also while the page is busy", waited < 4500, "\(Int(waited)) ms after the key") { failed = true }
            }
            if asked.by == "signal" {
                // (the page was kept busy on purpose: the app must leave when its three seconds are over, not when the page is done)
                if !check("quit: told to stop (SIGTERM) while the page was busy, the app left when its limit ran out", ms < 4500, "\(Int(ms)) ms; the page had not answered: \(notes["flushed"] as? Bool == false)") { failed = true }
            }
            record(ok: !failed, value: value, error: nil)
            return failed ? 1 : 0
        }
        record(ok: false, value: nil, error: ["message": "the app was told to quit while the script was running", "stack": ""])
        return 1
    }

    private var quitAskedAt = Date()

    private var pagePID: pid_t? {
        guard host.webView.responds(to: Selector(("_webProcessIdentifier"))),
              let pid = (host.webView.value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value, pid > 0 else { return nil }
        return pid
    }

    private func crashAgain() {
        guard !finished, let pid = pagePID else { return }
        crashesDone += 1
        kill(pid, SIGKILL)
    }

    /// After h.native('crashPage'): the app has started the page again, and it is up.
    private func recovered(since crashed: Date) {
        let seconds = (Date().timeIntervalSince(crashed) * 100).rounded() / 100
        let js = "JSON.stringify({ books: window.folio.metas.length, native: !!window.folioNative, hidden: document.hidden, url: location.href })"
        host.webView.evaluateJavaScript(js) { [weak self] value, _ in
            guard let self else { return }
            let page = (value as? String).flatMap { $0.data(using: .utf8) }.flatMap { try? JSONSerialization.jsonObject(with: $0) }
            var ok = page != nil
            var result: [String: Any] = ["recovered": page != nil, "seconds": seconds, "page": page ?? NSNull(), "crashes": self.crashesDone, "gaveUp": self.gaveUpAt != nil]
            if self.crashesWanted > 1 {
                let books = ((page as? [String: Any])?["books"] as? NSNumber)?.intValue ?? -1
                if !self.check("crash: the page's process ended \(self.crashesDone) times in a row, and the page is up again", page != nil, "\(seconds) s after the first; \(books) books") { ok = false }
                if self.crashesWanted > 3 {
                    let waited = self.gaveUpAt.map { (Date().timeIntervalSince($0) * 100).rounded() / 100 }
                    result["secondsAfterGivingUp"] = waited ?? NSNull()
                    if !self.check("crash: after the fourth the app stopped starting it, and tried once more by itself later", self.gaveUpAt != nil && (waited ?? 0) >= self.host.retryAfter * 0.8, "gave up: \(self.gaveUpAt != nil); up again \(waited ?? -1) s later (set to wait \(self.host.retryAfter) s; a minute outside tests)") { ok = false }
                }
            }
            self.finish(ok: ok, value: result, error: page == nil ? ["message": "the page did not answer after it was started again", "stack": ""] : nil)
        }
    }

    private func record(ok: Bool, value: Any?, error: [String: Any]?) {
        finished = true
        running = false
        var result: [String: Any] = [
            "ok": ok,
            "result": value ?? NSNull(),
            "error": error ?? NSNull(),
            "console": console,
            "seconds": (Date().timeIntervalSince(startedAt) * 100).rounded() / 100,
            "script": scriptURL.path,
            "profile": options.profile ?? "",
            "app": ["version": AppInfo.version, "build": AppInfo.build, "kind": AppInfo.buildKind],
        ]
        if !options.scriptArgs.isEmpty { result["args"] = options.scriptArgs }
        if !nativeChecks.isEmpty { result["nativeChecks"] = nativeChecks }
        let url = outDir.appendingPathComponent("result.json")
        do {
            let data = try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
            try data.write(to: url, options: .atomic)
        } catch {
            print("[test] could not write \(url.path): \(error.localizedDescription)")
        }
        if let error {
            let line = (error["line"] as? NSNumber).map { " (line \($0) of the script)" } ?? ""
            print("[test] FAILED: \(error["message"] as? String ?? "?")\(line)")
        }
        print("[test] \(ok ? "ok" : "failed"): \(url.path)")
    }

    // ------------------------------------------------------------------ messages from h
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        var answered = false
        let reply: Reply = { value, error in
            guard !answered else { return }
            answered = true
            replyHandler(value, error)
        }
        guard message.frameInfo.isMainFrame, let body = message.body as? [String: Any], let op = body["op"] as? String else { return reply(nil, "not a message") }
        let args = (body["args"] as? [String: Any]) ?? [:]
        let string = { (key: String) -> String in (args[key] as? String) ?? "" }
        let number = { (key: String) -> Double? in (args[key] as? NSNumber)?.doubleValue }
        let flag = { (key: String) -> Bool in (args[key] as? Bool) ?? false }

        switch op {
        case "log":
            print("[test] \(string("text"))")
            reply(true, nil)

        case "env":
            reply(environment(), nil)

        case "snap":
            snap(args, reply)

        case "windowShot":
            windowShot(name: string("name"), reply)

        case "key":
            key(string("key"), meta: flag("meta"), ctrl: flag("ctrl"), shift: flag("shift"), alt: flag("alt"), caps: flag("caps"), again: Int(number("held") ?? 0), reply)

        case "mouse":
            var mods: NSEvent.ModifierFlags = []
            if flag("meta") { mods.insert(.command) }
            if flag("ctrl") { mods.insert(.control) }
            if flag("shift") { mods.insert(.shift) }
            if flag("alt") { mods.insert(.option) }
            mouse(string("type"), x: number("x") ?? 0, y: number("y") ?? 0, button: Int(number("button") ?? 0), clicks: Int(number("clickCount") ?? 1), mods: mods, pen: number("pen"), tilt: number("tilt") ?? 0, reply)

        case "pinch":
            pinch(x: number("x") ?? 0, y: number("y") ?? 0, scale: number("scale") ?? 1, steps: Int(number("steps") ?? 8), reply)

        case "drop":
            drop(paths: (args["paths"] as? [String]) ?? [], x: number("x") ?? 640, y: number("y") ?? 430, reply)

        case "settle":
            settle(Int(number("times") ?? 2)) { reply(true, nil) }

        case "fixture":
            let url = fixturesDir.appendingPathComponent(Bridge.safeFileName(string("name")))
            guard FileManager.default.fileExists(atPath: url.path) else { return reply(nil, "no fixture \(url.path)") }
            reply(host.items(for: [url]).first.map { $0.merging(["file": url.path]) { a, _ in a } }, nil)

        case "fileItems":
            // (as for files opened from the Finder: tokens the page can fetch once)
            reply(host.items(for: ((args["paths"] as? [String]) ?? []).map { URL(fileURLWithPath: $0) }), nil)

        case "openFiles":
            host.open(((args["paths"] as? [String]) ?? []).map { URL(fileURLWithPath: $0) })
            reply(true, nil)

        case "queueOpenPanel":
            host.queuedChoices.append(((args["paths"] as? [String]) ?? []).map { URL(fileURLWithPath: $0) })
            reply(host.queuedChoices.count, nil)

        case "choosers":
            reply(["asked": host.choosersAsked, "queued": host.queuedChoices.count], nil)

        case "menuLog":
            reply(app.menuLog, nil)

        case "menu":
            // One of the app's own menu commands, chosen as from the menu bar (by its title; "…" as in the menu).
            // (Cut, Copy, Paste and Select All are not the app's own: they would act on the real clipboard)
            let title = string("title")
            let all = (NSApp.mainMenu?.items ?? []).flatMap { $0.submenu?.items ?? [] }
            guard let item = all.first(where: { $0.title == title }) else { return reply(nil, "no menu command \"\(title)\"") }
            guard item.target === app, let action = item.action else { return reply(nil, "\"\(title)\" is not one of the app's own commands") }
            guard app.validateMenuItem(item) else { return reply(["chosen": false, "enabled": false], nil) }
            NSApp.sendAction(action, to: app, from: item)
            settle(2) { reply(["chosen": true, "enabled": true], nil) }

        case "console":
            // (what the page has written to its console since the app started, uncaught errors among it)
            reply(console, nil)

        case "menuItems":
            reply(menuItems(), nil)

        case "savedFiles":
            reply(host.bridge.savedFiles, nil)

        case "badge":
            reply(["badge": host.bridge.lastBadge ?? NSNull(), "dockTile": NSApp.dockTile.badgeLabel ?? NSNull()] as [String: Any], nil)

        case "pasteboard":
            reply(pasteboard(), nil)

        case "window":
            reply(windowInfo(), nil)

        case "resize":
            if let window = app.window, let w = number("width"), let h = number("height") { window.setContentSize(NSSize(width: w, height: h)) }
            settle(2) { reply(self.windowInfo(), nil) }

        case "sha256":
            let url = URL(fileURLWithPath: string("path"))
            DispatchQueue.global(qos: .userInitiated).async {
                let result = Self.sha256(of: url)
                DispatchQueue.main.async {
                    if let result { reply(["sha256": result.0, "size": result.1], nil) } else { reply(nil, "cannot read \(url.path)") }
                }
            }

        case "stat":
            reply(Self.stat(URL(fileURLWithPath: string("path"))), nil)

        case "list":
            let dir = URL(fileURLWithPath: string("path"))
            if flag("deep") {
                var out: [String] = []
                if let walk = FileManager.default.enumerator(atPath: dir.path) { for case let p as String in walk { out.append(p) } }
                reply(out.sorted(), nil)
            } else {
                reply(((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).sorted(), nil)
            }

        case "readText":
            let max = Int(number("max") ?? 200_000)
            guard let data = try? Data(contentsOf: URL(fileURLWithPath: string("path")), options: .mappedIfSafe) else { return reply(nil, "cannot read \(string("path"))") }
            reply(String(decoding: data.prefix(max), as: UTF8.self), nil)

        case "write":
            // (only into the run's own folder)
            let url = outDir.appendingPathComponent(Bridge.safeFileName(string("name")))
            do {
                try Data(string("text").utf8).write(to: url, options: .atomic)
                reply(url.path, nil)
            } catch { reply(nil, error.localizedDescription) }

        case "remove":
            // (only what lies in the run's own folder: a large file a script "saved" and has done with)
            let url = URL(fileURLWithPath: string("path")).resolvingSymlinksInPath().standardizedFileURL
            let home = outDir.resolvingSymlinksInPath().standardizedFileURL.path
            guard url.path.hasPrefix(home + "/") else { return reply(nil, "not in this run's folder: \(url.path)") }
            do {
                try FileManager.default.removeItem(at: url)
                reply(true, nil)
            } catch { reply(nil, error.localizedDescription) }

        case "snapshot":
            snapshot(args, reply)

        case "netProbe":
            // To see that the page cannot reach the network without anything ever leaving this Mac: a listener on
            // 127.0.0.1 that counts the connections made to it. → { port, connections }. With { knock: true } the
            // app itself connects once first, which must count (it shows that the listener hears).
            netProbe(knock: flag("knock"), reply)

        case "quit":
            // The run ends here, and the app leaves as it does for a person: its window is closed (by: "close", what
            // the red button and Command-W do) or it is told to quit (by: "terminate": Quit Folio, Command-Q, the
            // Dock), or it is told to stop from outside (by: "signal": kill, SIGTERM), or as by a
            // person: by: "key" (Command-Q through the menu bar), by: "dock" (the system's own request). AppKit ends these two
            // in another way than a call of terminate from a script: it calls terminate once more when all is saved. Either way the page is asked
            // to save and is waited for, three seconds at most; then files still on their way to their place are
            // waited for; then the app is gone. `value` becomes the run's result, with how the leaving went.
            // { busy: ms } first keeps the page busy for that long, so that it cannot answer. { again: ms }: that long
            // after the first time it is asked for once more, as with Command-Q pressed twice.
            let asked = string("by")
            let by = ["terminate", "signal", "dock", "key"].contains(asked) ? asked : "close"
            quitAsked = (by, args["value"])
            reply(true, nil)
            let busy = number("busy") ?? 0
            let leave = { [weak self] in
                self?.quitAskedAt = Date()
                switch by {
                case "terminate": NSApp.terminate(nil)
                case "signal": kill(getpid(), SIGTERM)
                case "dock":
                    // the system's request to quit, as it comes from the Dock, the app switcher and at logging out
                    let me = NSAppleEventDescriptor(processIdentifier: getpid())
                    let ask = NSAppleEventDescriptor(eventClass: AEEventClass(kCoreEventClass), eventID: AEEventID(kAEQuitApplication), targetDescriptor: me, returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
                    _ = try? ask.sendEvent(options: .noReply, timeout: 5)
                case "key":
                    // Command-Q the way it goes for a person: the window offers it to the page, and WebKit, once the page has
                    // left it alone, sends it on to the menu bar
                    guard let self, let window = self.app.window else { return }
                    self.app.quitsForReal = true
                    window.makeFirstResponder(self.host.webView)
                    if let q = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, characters: "q", charactersIgnoringModifiers: "q", isARepeat: false, keyCode: 12) {
                        // (with --show the window has the keyboard: then out of the queue of events, like a press)
                        if window.isReallyKey { NSApp.postEvent(q, atStart: false) } else if !window.performKeyEquivalent(with: q) { _ = NSApp.mainMenu?.performKeyEquivalent(with: q) }
                    }
                default: self?.app.window?.performClose(nil)
                }
            }
            if let again = number("again") { after(0.15 + again / 1000) { onMain(leave) } }
            after(0.05) { [weak self] in
                guard let self else { return }
                if busy > 0 { self.host.webView.evaluateJavaScript("(() => { const until = Date.now() + \(busy); while (Date.now() < until) {} })(); void 0", completionHandler: nil) }
                after(0.1, leave)
            }

        case "reload":
            // What View > Reload does. The script goes down with the page, and when it is up again the run ends, as
            // after "crashPage". { byPage }: the page is about to do that by itself (a backup brought back into an
            // empty library), and nothing is done here.
            crashedAt = Date()
            crashesWanted = 1
            crashesDone = 1
            reply(true, nil)
            if !flag("byPage") { after(0.05) { [weak self] in self?.app.loadAnew() } }

        case "crashPage":
            // The page's process is killed, as if it had crashed. The script goes down with it. The app is to start
            // the page again; when it is up the run ends: ok, with { recovered, seconds, page: { books, … } }.
            // { times: 4 }: it is killed again each time it has come up, that many times in all. After the fourth
            // within a minute the app stops starting it and tries once more later: after { retryAfter: seconds }
            // here, after a minute outside tests.
            guard let pid = pagePID else { return reply(nil, "this WebKit does not say which process the page runs in") }
            crashedAt = Date()
            crashesWanted = max(1, Int(number("times") ?? 1))
            crashesDone = 1
            if let wait = number("retryAfter"), wait > 0 { host.retryAfter = wait }
            reply(true, nil)
            after(0.05) { kill(pid, SIGKILL) }

        case "loseStorage":
            // WebKit's networking process, which holds the library's databases, is ended as if it had crashed. The page
            // goes on over new connections (js/idb.js), and so does the script, which sees for itself what is kept.
            let store = host.webView.configuration.websiteDataStore
            let end = Selector(("_terminateNetworkProcess"))
            guard store.responds(to: end) else { return reply(nil, "this WebKit has no way to end its networking process") }
            store.perform(end)
            reply(true, nil)

        case "wheel":
            var mods: NSEvent.ModifierFlags = []
            if flag("meta") { mods.insert(.command) }
            if flag("ctrl") { mods.insert(.control) }
            if flag("shift") { mods.insert(.shift) }
            if flag("alt") { mods.insert(.option) }
            wheel(x: number("x") ?? 0, y: number("y") ?? 0, dx: number("dx") ?? 0, dy: number("dy") ?? 0, lines: flag("lines"), phase: string("phase"), momentum: string("momentum"), mods: mods, reply)

        case "hitTest":
            // Whose a point of the window is, as AppKit sees it (page coordinates): the page's, or the title bar's.
            guard let window = app.window, let frameView = window.contentView?.superview else { return reply(nil, "no window") }
            let at = windowPoint(number("x") ?? 0, number("y") ?? 0)
            let hit = frameView.hitTest(at)
            var chain: [String] = []
            var view = hit
            while let v = view, chain.count < 8 {
                chain.append(NSStringFromClass(type(of: v)))
                view = v.superview
            }
            reply(["view": chain.first ?? "", "chain": chain, "page": isThePages(at), "movesWindow": hit?.mouseDownCanMoveWindow ?? false] as [String: Any], nil)

        case "pressWindow":
            // A press of the mouse handed to the window, which finds out itself whose it is (the page's, the title
            // bar's), as it does with a person's. { x, y, clickCount }. → what the title bar's strip made of the
            // presses it got so far (nothing is moved or zoomed in a test: it is only noted).
            guard let window = app.window else { return reply(nil, "no window") }
            let at = windowPoint(number("x") ?? 0, number("y") ?? 0)
            let clicks = Int(number("clickCount") ?? 1)
            for kind in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                eventNumber += 1
                if let event = NSEvent.mouseEvent(with: kind, location: at, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                                                  context: nil, eventNumber: eventNumber, clickCount: clicks, pressure: kind == .leftMouseDown ? 1 : 0) {
                    window.sendEvent(event)
                }
            }
            settle(2) { reply(["strip": (window.contentView as? Backdrop)?.presses ?? []] as [String: Any], nil) }

        case "saveOptions":
            // How the next saves go (see the README): answers: ['cancel'] for the next save panels in turn;
            // forceCopy / pieceDelay / pieceSize: write as onto another disk, slowly; quit: 'wait' | 'quit', the
            // answer to "a file is still being saved" when the app is told to quit.
            if let answers = args["answers"] as? [String] { host.bridge.queuedSaveAnswers += answers }
            if let force = args["forceCopy"] as? Bool { host.bridge.saves.forceCopy = force }
            if let delay = number("pieceDelay") { host.bridge.saves.pieceDelay = delay }
            if let size = number("pieceSize"), size >= 1 { host.bridge.saves.pieceSize = Int(size) }
            if let answer = args["quit"] as? String { app.quitAnswer = answer == "quit" ? "quit" : "wait" }
            reply(["inFlight": host.bridge.saves.names, "queuedAnswers": host.bridge.queuedSaveAnswers, "uploads": host.uploads.count] as [String: Any], nil)

        case "cancelSaves":
            host.cancelSaves()
            reply(true, nil)

        case "flush":
            // What the app asks of the page before it quits, without quitting. → whether the page said all is saved.
            host.flush(leaving: false) { saved in reply(saved, nil) }

        case "counters":
            reply([
                "requestsRefused": host.scheme.refused, "navigationsRefused": host.navigationsRefused, "externalAsked": host.bridge.externalAsked,
                "uploads": host.uploads.count, "savesInFlight": host.bridge.saves.names,
            ] as [String: Any], nil)

        case "defaults":
            // The app's preferences as they are on disk: the names. { plant: 'name' } writes one first, the way
            // AppKit or WebKit might during a test; it must be gone again after the run (the next launch looks).
            if !string("plant").isEmpty { UserDefaults.standard.set(true, forKey: string("plant")) }
            UserDefaults.standard.synchronize()
            reply(["keys": (UserDefaults.standard.persistentDomain(forName: AppInfo.bundleID) ?? [:]).keys.sorted()], nil)

        case "secondFolio":
            // A second Folio is started on this test's own library while this one has it open, with files to open:
            // { paths: […] }. It must pass them to this one and leave ({ plain: true }: without being told to hand
            // over, as a test's second copy is refused: status 75). → { status, stdout, stderr, milliseconds }
            secondFolio(paths: (args["paths"] as? [String]) ?? [], plain: flag("plain"), reply)

        default:
            reply(nil, "unknown test operation: \(op)")
        }
    }

    /// A yes or no of the web view's that has no public name (nil: this WebKit has no such thing).
    private func flagOfWebView(_ name: String) -> Any? {
        let selector = Selector((name))
        guard host.webView.responds(to: selector), let implementation = host.webView.method(for: selector) else { return nil }
        typealias Getter = @convention(c) (AnyObject, Selector) -> Bool
        return unsafeBitCast(implementation, to: Getter.self)(host.webView, selector)
    }

    private func environment() -> [String: Any] {
        var env: [String: Any] = [
            "out": outDir.path,
            "saved": host.bridge.savedDir?.path ?? "",
            "fixtures": fixturesDir.path,
            "webRoot": host.scheme.root.path,
            "profile": options.profile ?? "",
            "dataDirectory": Profile.dataDirectory(for: options.profile).path,
            "defaultDataDirectory": Profile.dataDirectory(for: nil).path,
            "profileIdentifier": options.profile.map { Profile.uuid(for: $0).uuidString.lowercased() } ?? "",
            "args": options.scriptArgs,
            "stealth": options.stealth,
            "offlineRule": host.offline,
            "offlineRuleTries": host.offlineRuleTries,
            "acceptsFiles": options.acceptFiles,
            "lockdown": ["system": WebHost.systemLockdown, "pretended": options.pretendLockdown != nil] as [String: Any],
            "startLimit": host.startLimit,
            "features": WebHost.featuresOff,
            "storageMarked": Profile.storageMarked,
            "smartQuotes": flagOfWebView("isAutomaticQuoteSubstitutionEnabled") ?? NSNull(),
            "smartDashes": flagOfWebView("isAutomaticDashSubstitutionEnabled") ?? NSNull(),
            "topInset": Double(host.topInset),
            "buildKind": AppInfo.buildKind,
            "runFolder": Paths.run(test: true).path,
            "occlusionIgnored": WebHost.occlusionIgnored,
            "trackingPreventionOff": Profile.trackingPreventionOff,
            "displayAsleep": CGDisplayIsAsleep(CGMainDisplayID()) != 0,
            "screenLocked": ((CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool) ?? false,
            "version": AppInfo.version,
            "build": AppInfo.build,
            "bundle": Bundle.main.bundlePath,
            "bundleID": AppInfo.bundleID,
            "os": ProcessInfo.processInfo.operatingSystemVersionString,
            "pid": ProcessInfo.processInfo.processIdentifier,
        ]
        if let report = app.snapshotReport { env["launchSnapshot"] = report.dictionary }
        return env
    }

    // ------------------------------------------------------------------ pictures
    /// The web view as WebKit paints it (the page and its WebGL canvas), as a PNG in the run's folder.
    private func snap(_ args: [String: Any], _ reply: @escaping Reply) {
        var name = Bridge.safeFileName((args["name"] as? String) ?? "snap")
        if name.lowercased().hasSuffix(".png") { name = String(name.dropLast(4)) }
        let view = host.webView
        let config = WKSnapshotConfiguration()
        config.afterScreenUpdates = true
        var width = view.bounds.width
        if let r = args["rect"] as? [String: Any] {
            let v = { (k: String) -> CGFloat in CGFloat((r[k] as? NSNumber)?.doubleValue ?? 0) }
            let rect = NSRect(x: v("x"), y: v("y"), width: v("width"), height: v("height")).intersection(view.bounds)
            if rect.width >= 1, rect.height >= 1 {
                config.rect = rect
                width = rect.width
            }
        }
        // scale: picture pixels for each CSS pixel (1: small files; default: as the screen has it, 2 on a Retina display)
        if let scale = (args["scale"] as? NSNumber)?.doubleValue, scale > 0 {
            let backing = Double(view.window?.backingScaleFactor ?? 2)
            config.snapshotWidth = NSNumber(value: Double(width) * scale / backing)
        }
        let url = outDir.appendingPathComponent(name + ".png")
        view.takeSnapshot(with: config) { image, error in
            guard let image, let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
                  let png = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])
            else { return reply(nil, "no picture: \(error?.localizedDescription ?? "?")") }
            do {
                try png.write(to: url, options: .atomic)
                reply(["path": url.path, "width": cg.width, "height": cg.height].merging(Self.look(cg)) { a, _ in a }, nil)
            } catch { reply(nil, error.localizedDescription) }
        }
    }

    /// A rough measure of what a picture shows, for checks that cannot look: how many different colours a coarse
    /// grid of it has (a blank sheet: 1), and how light it is (0 … 255).
    private static func look(_ image: CGImage) -> [String: Any] {
        let side = 64
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        let drawn = pixels.withUnsafeMutableBytes { raw -> Bool in
            guard let context = CGContext(data: raw.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.interpolationQuality = .none
            context.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
            return true
        }
        guard drawn else { return [:] }
        var seen = Set<UInt32>()
        var sum = 0.0
        var darkest = 255.0
        var lightest = 0.0
        for i in stride(from: 0, to: pixels.count, by: 4) {
            let (r, g, b) = (pixels[i], pixels[i + 1], pixels[i + 2])
            seen.insert(UInt32(r >> 3) << 10 | UInt32(g >> 3) << 5 | UInt32(b >> 3))
            let l = 0.2126 * Double(r) + 0.7152 * Double(g) + 0.0722 * Double(b)
            sum += l
            darkest = min(darkest, l)
            lightest = max(lightest, l)
        }
        return ["colors": seen.count, "brightness": (sum / Double(side * side)).rounded(), "darkest": darkest.rounded(), "lightest": lightest.rounded()]
    }

    /// The whole window: the page's picture (it fills the window, the title bar's strip included), and over it the
    /// three buttons of the title bar as AppKit draws them. To see what the top of the window looks like.
    /// (AppKit draws the buttons into a picture of the window's frame; of that picture only the three discs are
    /// taken, since the rest of it is the window's flat colour where on screen the page shows.)
    private func windowShot(name: String, _ reply: @escaping Reply) {
        guard let window = app.window, let frameView = window.contentView?.superview else { return reply(nil, "no window") }
        let view = host.webView
        let url = outDir.appendingPathComponent(Bridge.safeFileName(name.isEmpty ? "window" : name) + ".png")
        let chrome = frameView.bitmapImageRepForCachingDisplay(in: frameView.bounds)
        if let chrome { frameView.cacheDisplay(in: frameView.bounds, to: chrome) }
        var buttons: [NSRect] = []
        for kind in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
            guard let button = window.standardWindowButton(kind), !button.isHidden else { continue }
            buttons.append(button.convert(button.bounds, to: frameView))
        }
        view.takeSnapshot(with: nil) { image, error in
            let size = frameView.bounds.size
            let out = NSImage(size: size)
            out.lockFocus()
            window.backgroundColor.setFill()
            NSRect(origin: .zero, size: size).fill()
            let flip = { (r: NSRect) -> NSRect in frameView.isFlipped ? NSRect(x: r.minX, y: size.height - r.maxY, width: r.width, height: r.height) : r }
            if let image { image.draw(in: flip(view.convert(view.bounds, to: frameView))) }
            if let chrome {
                for frame in buttons {
                    let side = min(frame.width, frame.height)
                    let disc = flip(NSRect(x: frame.midX - side / 2, y: frame.midY - side / 2, width: side, height: side))
                    NSGraphicsContext.saveGraphicsState()
                    NSBezierPath(ovalIn: disc).addClip()
                    chrome.draw(in: disc, from: disc, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
                    NSGraphicsContext.restoreGraphicsState()
                }
            }
            out.unlockFocus()
            guard let tiff = out.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) else {
                return reply(nil, "no picture: \(error?.localizedDescription ?? "?")")
            }
            do {
                try png.write(to: url, options: .atomic)
                reply(["path": url.path, "titleBarHeight": window.frame.height - window.contentLayoutRect.height, "buttons": buttons.count], nil)
            } catch { reply(nil, error.localizedDescription) }
        }
    }

    // ------------------------------------------------------------------ waiting for the page
    /// Events go to the page's process one after another, each when the one before is answered. A script asked to
    /// run there comes back only after what was sent before it: a few such round trips, and the events are through.
    private func settle(_ times: Int, _ then: @escaping () -> Void) {
        guard times > 0 else { return then() }
        host.webView.evaluateJavaScript("void 0") { [weak self] _, _ in
            guard let self else { return }
            self.settle(times - 1, then)
        }
    }

    // ------------------------------------------------------------------ keys
    private static let namedKeys: [String: (String, UInt16, NSEvent.ModifierFlags)] = [
        "ArrowUp": ("\u{F700}", 126, [.numericPad, .function]), "ArrowDown": ("\u{F701}", 125, [.numericPad, .function]),
        "ArrowLeft": ("\u{F702}", 123, [.numericPad, .function]), "ArrowRight": ("\u{F703}", 124, [.numericPad, .function]),
        "Escape": ("\u{1B}", 53, []), "Enter": ("\r", 36, []), "Tab": ("\t", 48, []), " ": (" ", 49, []), "Space": (" ", 49, []),
        "Backspace": ("\u{7F}", 51, []), "Delete": ("\u{F728}", 117, [.function]),
        "Home": ("\u{F729}", 115, [.function]), "End": ("\u{F72B}", 119, [.function]),
        "PageUp": ("\u{F72C}", 116, [.function]), "PageDown": ("\u{F72D}", 121, [.function]),
        "F1": ("\u{F704}", 122, [.function]), "F2": ("\u{F705}", 120, [.function]), "F3": ("\u{F706}", 99, [.function]),
        "F4": ("\u{F707}", 118, [.function]), "F5": ("\u{F708}", 96, [.function]), "F6": ("\u{F709}", 97, [.function]),
        "F7": ("\u{F70A}", 98, [.function]), "F8": ("\u{F70B}", 100, [.function]), "F9": ("\u{F70C}", 101, [.function]),
        "F10": ("\u{F70D}", 109, [.function]), "F11": ("\u{F70E}", 103, [.function]), "F12": ("\u{F70F}", 111, [.function]),
    ]
    // (where the keys are on an American keyboard)
    private static let keyCodes: [Character: UInt16] = [
        "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17,
        "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33,
        "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "`": 50,
    ]
    private static let shiftedKeys: [Character: Character] = [
        "!": "1", "@": "2", "#": "3", "$": "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0", "_": "-", "+": "=",
        "{": "[", "}": "]", "|": "\\", ":": ";", "\"": "'", "<": ",", ">": ".", "?": "/", "~": "`",
    ]

    private func keyEvent(_ type: NSEvent.EventType, flags: NSEvent.ModifierFlags, chars: String, plain: String, code: UInt16, again: Bool = false) -> NSEvent? {
        guard let window = app.window else { return nil }
        return NSEvent.keyEvent(with: type, location: .zero, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime,
                                windowNumber: window.windowNumber, context: nil, characters: chars, charactersIgnoringModifiers: plain, isARepeat: again, keyCode: code)
    }

    /// A key goes down and comes up again, with the modifier keys pressed before it and let go after it, each as
    /// the keyboard would report it. A key with Command or Control is first offered as a key equivalent, as AppKit
    /// offers it: to the window (where the web view lets the page have it first) and then to the menu bar.
    /// `caps`: Caps Lock is on (a letter comes as a capital, and no Shift with it). `again`: how often the key comes
    /// again while it is held down.
    private func key(_ key: String, meta: Bool, ctrl: Bool, shift: Bool, alt: Bool, caps: Bool, again: Int, _ reply: @escaping Reply) {
        guard let window = app.window else { return reply(nil, "no window") }
        let view = host.webView
        var chars: String
        var plain: String
        var code: UInt16 = 0
        var extra: NSEvent.ModifierFlags = []
        var shift = shift
        if let named = Self.namedKeys[key] {
            (chars, code, extra) = named
            plain = chars
        } else if key.count == 1, let ch = key.first {
            var base = Character(ch.lowercased())
            if let unshifted = Self.shiftedKeys[ch] {
                base = unshifted
                shift = true
            } else if ch.isLetter, ch.isUppercase {
                shift = true
            }
            code = Self.keyCodes[base] ?? 0
            let typed: Character = shift ? (Self.shiftedKeys.first { $0.value == base }?.key ?? Character(base.uppercased())) : base
            plain = String(typed)
            chars = plain
            if ctrl, let ascii = base.asciiValue, base.isLetter {
                chars = String(UnicodeScalar(ascii & 0x1f))
            } else if meta {
                chars = String(base) // (with Command the keyboard gives the plain letter)
            } else if caps, base.isLetter {
                chars = shift ? String(base) : base.uppercased()
            }
        } else {
            return reply(nil, "unknown key \"\(key)\" (a single character, or a name such as ArrowLeft, Escape, Enter, PageDown, F3)")
        }
        if window.firstResponder !== view { window.makeFirstResponder(view) }

        // the modifier keys, in the order a hand presses them
        let modifiers: [(Bool, NSEvent.ModifierFlags, UInt16)] = [(ctrl, .control, 59), (alt, .option, 58), (shift, .shift, 56), (meta, .command, 55)]
        var held: NSEvent.ModifierFlags = []
        for (on, flagBit, keyCode) in modifiers where on {
            held.insert(flagBit)
            if let e = keyEvent(.flagsChanged, flags: held, chars: "", plain: "", code: keyCode) { view.flagsChanged(with: e) }
        }
        let flags = held.union(extra).union(caps ? .capsLock : [])
        var route = "keyDown"
        func down(_ n: Int) {
            if let down = keyEvent(.keyDown, flags: flags, chars: chars, plain: plain, code: code, again: n > 0) {
                if meta || ctrl {
                    if window.performKeyEquivalent(with: down) {
                        route = "window key equivalent"
                    } else if NSApp.mainMenu?.performKeyEquivalent(with: down) == true {
                        route = "menu key equivalent"
                    } else {
                        view.keyDown(with: down)
                    }
                } else {
                    view.keyDown(with: down)
                }
            }
            Self.turn()
            if n < again { DispatchQueue.main.asyncAfter(deadline: .now() + 0.033) { down(n + 1) } } else { up() }
        }
        func up() {
            settle(2) { [weak self] in
                guard let self else { return }
                if let up = self.keyEvent(.keyUp, flags: flags, chars: chars, plain: plain, code: code) { view.keyUp(with: up) }
                for (on, flagBit, keyCode) in modifiers.reversed() where on {
                    held.remove(flagBit)
                    if let e = self.keyEvent(.flagsChanged, flags: held, chars: "", plain: "", code: keyCode) { view.flagsChanged(with: e) }
                }
                Self.turn()
                self.settle(2) { reply(["route": route], nil) }
            }
        }
        down(0)
    }

    /// The app's event loop turns once, as it does for every real key: NSUndoManager ends a step only then, and without it
    /// all that a test types would be one.
    private static func turn() {
        guard let e = NSEvent.otherEvent(with: .applicationDefined, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                         windowNumber: 0, context: nil, subtype: 0, data1: 0, data2: 0) else { return }
        NSApp.postEvent(e, atStart: false)
    }

    // ------------------------------------------------------------------ mouse
    /// A point of the page (CSS pixels from its top left corner) as the window has it.
    /// Whether a click at this point of the window would be the page's (and not the title bar's or a button's).
    private func isThePages(_ at: NSPoint) -> Bool {
        guard let frameView = app.window?.contentView?.superview, let hit = frameView.hitTest(at) else { return false }
        return hit === host.webView || hit.isDescendant(of: host.webView)
    }

    private func windowPoint(_ x: Double, _ y: Double) -> NSPoint {
        let view = host.webView
        return view.convert(NSPoint(x: x, y: view.isFlipped ? y : Double(view.bounds.height) - y), to: nil)
    }

    private func mouse(_ type: String, x: Double, y: Double, button: Int, clicks: Int, mods: NSEvent.ModifierFlags, pen: Double? = nil, tilt: Double = 0, _ reply: @escaping Reply) {
        guard let window = app.window else { return reply(nil, "no window") }
        let view = host.webView
        let at = windowPoint(x, y)
        let make = { (kind: NSEvent.EventType, count: Int, pressure: Float) -> NSEvent? in
            self.eventNumber += 1
            let plain = NSEvent.mouseEvent(with: kind, location: at, modifierFlags: mods, timestamp: ProcessInfo.processInfo.systemUptime,
                                           windowNumber: window.windowNumber, context: nil, eventNumber: self.eventNumber, clickCount: count, pressure: pressure)
            // (a tablet's pen: the same event with the fields a tablet's driver fills in)
            guard let pen, let raw = plain?.cgEvent else { return plain }
            raw.setIntegerValueField(.mouseEventSubtype, value: 1)
            raw.setDoubleValueField(.mouseEventPressure, value: pen)
            raw.setDoubleValueField(.tabletEventPointPressure, value: pen)
            raw.setDoubleValueField(.tabletEventTiltX, value: tilt)
            return NSEvent(cgEvent: raw)
        }
        // A press on a point that is not the page's (the title bar's strip, one of its buttons) is not handed to the
        // page: it would not get it from a person's mouse either. (Moves are: WebKit hears those over all of the view.)
        if type == "down" || type == "click", !isThePages(at) {
            return reply(["delivered": false, "why": "that point of the window is not the page's"] as [String: Any], nil)
        }
        let bit = button == 0 ? 1 : button == 2 ? 2 : 4
        let down = { () -> Void in
            self.buttonsDown.insert(button)
            Self.heldButtons |= bit
            switch button {
            case 0: if let e = make(.leftMouseDown, clicks, 1) { view.mouseDown(with: e) }
            case 2: if let e = make(.rightMouseDown, clicks, 1) { view.rightMouseDown(with: e) }
            default: if let e = make(.otherMouseDown, clicks, 1) { view.otherMouseDown(with: e) }
            }
        }
        let up = { () -> Void in
            self.buttonsDown.remove(button)
            Self.heldButtons &= ~bit
            switch button {
            case 0: if let e = make(.leftMouseUp, clicks, 0) { view.mouseUp(with: e) }
            case 2: if let e = make(.rightMouseUp, clicks, 0) { view.rightMouseUp(with: e) }
            default: if let e = make(.otherMouseUp, clicks, 0) { view.otherMouseUp(with: e) }
            }
        }
        let move = { () -> Void in
            if self.buttonsDown.contains(2), !self.buttonsDown.contains(0) {
                if let e = make(.rightMouseDragged, 0, 1) { view.rightMouseDragged(with: e) }
            } else if let e = make(.leftMouseDragged, 0, self.buttonsDown.contains(0) ? 1 : 0) {
                // Also with no button held. A made-up NSEvent of the "mouse moved" kind never reaches the page (found
                // by trying: the real mouse's do, these do not, whichever way they are handed to the view), while one of
                // the "dragged" kind does, and with no button down (see takeOverButtons) the page gets from it
                // exactly what the mouse passing over gives: mousemove and pointermove with buttons 0.
                view.mouseDragged(with: e)
            }
        }
        switch type {
        case "down": down()
        case "up": up()
        case "move", "drag": move()
        case "click":
            move()
            down()
            return settle(2) {
                up()
                self.settle(2) { reply(true, nil) }
            }
        default:
            return reply(nil, "unknown mouse event \"\(type)\" (down, up, move, drag, click)")
        }
        settle(2) { reply(true, nil) }
    }

    // ------------------------------------------------------------------ a pinch on the trackpad
    /// What AppKit sends a view for two fingers pinching: magnify events, begun, changed, ended. There is no way to
    /// make one but to describe it; WebKit asks an event only for the things answered here.
    private final class MagnifyEvent: NSEvent {
        private let where_: NSPoint
        private let amount: CGFloat
        private let gesturePhase: NSEvent.Phase
        private let number: Int
        private let when: TimeInterval

        init(at: NSPoint, amount: CGFloat, phase: NSEvent.Phase, windowNumber: Int) {
            self.where_ = at
            self.amount = amount
            self.gesturePhase = phase
            self.number = windowNumber
            self.when = ProcessInfo.processInfo.systemUptime
            super.init()
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { nil }

        override var type: NSEvent.EventType { .magnify }
        override var locationInWindow: NSPoint { where_ }
        override var magnification: CGFloat { amount }
        override var rotation: Float { 0 }
        override var phase: NSEvent.Phase { gesturePhase }
        override var momentumPhase: NSEvent.Phase { [] }
        override var modifierFlags: NSEvent.ModifierFlags { [] }
        override var timestamp: TimeInterval { when }
        override var windowNumber: Int { number }
        override var window: NSWindow? { NSApp.window(withWindowNumber: number) }
    }

    /// Pinch at a point of the page until it is `scale` times as large (below 1: smaller), in `steps` moves.
    private func pinch(x: Double, y: Double, scale: Double, steps: Int, _ reply: @escaping Reply) {
        guard let window = app.window, scale > 0 else { return reply(nil, "no window, or no scale") }
        let view = host.webView
        let at = windowPoint(x, y)
        let n = max(1, steps)
        // AppKit's magnification adds up: each event says how much larger than at the one before
        let each = CGFloat(pow(scale, 1 / Double(n)) - 1)
        var events: [MagnifyEvent] = [MagnifyEvent(at: at, amount: 0, phase: .began, windowNumber: window.windowNumber)]
        for _ in 0..<n { events.append(MagnifyEvent(at: at, amount: each, phase: .changed, windowNumber: window.windowNumber)) }
        events.append(MagnifyEvent(at: at, amount: 0, phase: .ended, windowNumber: window.windowNumber))
        func next(_ i: Int) {
            guard i < events.count else { return reply(true, nil) }
            view.magnify(with: events[i])
            settle(1) { next(i + 1) }
        }
        next(0)
    }

    // ------------------------------------------------------------------ the scroll wheel, two fingers on the trackpad
    /// A scroll event as the system makes it (so that everything WebKit asks of one has an answer), but for this
    /// window and this place in it: an event made here belongs to no window.
    private final class ScrollEvent: NSEvent {
        private let base: NSEvent
        private let where_: NSPoint
        private let number: Int
        private let flags: NSEvent.ModifierFlags
        private let when: TimeInterval

        init(base: NSEvent, at: NSPoint, windowNumber: Int, flags: NSEvent.ModifierFlags) {
            self.base = base
            self.where_ = at
            self.number = windowNumber
            self.flags = flags
            self.when = ProcessInfo.processInfo.systemUptime
            super.init()
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { nil }

        override var type: NSEvent.EventType { .scrollWheel }
        override var locationInWindow: NSPoint { where_ }
        override var windowNumber: Int { number }
        override var window: NSWindow? { NSApp.window(withWindowNumber: number) }
        override var modifierFlags: NSEvent.ModifierFlags { flags }
        override var timestamp: TimeInterval { when }
        override var deltaX: CGFloat { base.deltaX }
        override var deltaY: CGFloat { base.deltaY }
        override var deltaZ: CGFloat { base.deltaZ }
        override var scrollingDeltaX: CGFloat { base.scrollingDeltaX }
        override var scrollingDeltaY: CGFloat { base.scrollingDeltaY }
        override var hasPreciseScrollingDeltas: Bool { base.hasPreciseScrollingDeltas }
        override var phase: NSEvent.Phase { base.phase }
        override var momentumPhase: NSEvent.Phase { base.momentumPhase }
        override var isDirectionInvertedFromDevice: Bool { base.isDirectionInvertedFromDevice }
        override var cgEvent: CGEvent? { base.cgEvent }
        // (WebKit also asks these three, which have no public names)
        private func whole(_ name: String, _ fallback: Int) -> Int {
            let selector = Selector((name))
            guard base.responds(to: selector), let implementation = base.method(for: selector) else { return fallback }
            typealias Getter = @convention(c) (AnyObject, Selector) -> Int
            return unsafeBitCast(implementation, to: Getter.self)(base, selector)
        }
        private func real(_ name: String, _ fallback: Double) -> Double {
            let selector = Selector((name))
            guard base.responds(to: selector), let implementation = base.method(for: selector) else { return fallback }
            typealias Getter = @convention(c) (AnyObject, Selector) -> Double
            return unsafeBitCast(implementation, to: Getter.self)(base, selector)
        }
        @objc(_scrollCount) func scrollCount() -> Int { whole("_scrollCount", 1) }
        @objc(_unacceleratedScrollingDeltaX) func unacceleratedX() -> Double { real("_unacceleratedScrollingDeltaX", Double(base.scrollingDeltaX)) }
        @objc(_unacceleratedScrollingDeltaY) func unacceleratedY() -> Double { real("_unacceleratedScrollingDeltaY", Double(base.scrollingDeltaY)) }
    }

    /// The wheel turned, or two fingers moved on the trackpad, over a point of the page. dx, dy: how far, as the
    /// page will read it (deltaX, deltaY: down and to the right are positive), in points, or with `lines` in
    /// notches of a mouse wheel. phase / momentum: '' (a mouse wheel) or began, changed, ended (two fingers; then
    /// the gliding on after they lift).
    private func wheel(x: Double, y: Double, dx: Double, dy: Double, lines: Bool, phase: String, momentum: String, mods: NSEvent.ModifierFlags, _ reply: @escaping Reply) {
        guard let window = app.window else { return reply(nil, "no window") }
        guard let cg = CGEvent(scrollWheelEvent2Source: nil, units: lines ? .line : .pixel, wheelCount: 2, wheel1: Int32((-dy).rounded()), wheel2: Int32((-dx).rounded()), wheel3: 0) else {
            return reply(nil, "no scroll event could be made")
        }
        let phases: [String: Int64] = ["began": 1, "changed": 2, "ended": 4, "cancelled": 8, "mayBegin": 128]
        let momenta: [String: Int64] = ["began": 1, "changed": 2, "ended": 3]
        if let p = phases[phase] { cg.setIntegerValueField(.scrollWheelEventScrollPhase, value: p) }
        if let m = momenta[momentum] { cg.setIntegerValueField(.scrollWheelEventMomentumPhase, value: m) }
        if !lines { cg.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1) }
        guard let base = NSEvent(cgEvent: cg) else { return reply(nil, "no scroll event could be made") }
        let event = ScrollEvent(base: base, at: windowPoint(x, y), windowNumber: window.windowNumber, flags: mods)
        host.webView.scrollWheel(with: event)
        settle(2) { reply(true, nil) }
    }

    // ------------------------------------------------------------------ a second Folio on the same library
    private func secondFolio(paths: [String], plain: Bool, _ reply: @escaping Reply) {
        guard let program = Bundle.main.executableURL, let profile = options.profile else { return reply(nil, "no program, or no test library") }
        let second = Process()
        second.executableURL = program
        // (always on this test's own library: never without --profile)
        second.arguments = ["--profile", profile] + (plain ? [] : ["--hand-over", "--hand-over-wait", "0.2"]) + paths
        let out = Pipe()
        let err = Pipe()
        second.standardOutput = out
        second.standardError = err
        let began = Date()
        second.terminationHandler = { done in
            let stdout = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            let stderr = String(decoding: err.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            let ms = (Date().timeIntervalSince(began) * 1000).rounded()
            onMain { reply(["status": Int(done.terminationStatus), "stdout": stdout, "stderr": stderr, "milliseconds": ms] as [String: Any], nil) }
        }
        do { try second.run() } catch { reply(nil, "the second Folio did not start: \(error.localizedDescription)") }
    }

    // ------------------------------------------------------------------ files dropped from the Finder
    /// What AppKit tells a view about a drag over it.
    private final class Drag: NSObject, NSDraggingInfo {
        let board: NSPasteboard
        let at: NSPoint
        weak var target: NSWindow?
        let number: Int

        init(board: NSPasteboard, at: NSPoint, target: NSWindow, number: Int) {
            self.board = board
            self.at = at
            self.target = target
            self.number = number
        }

        var draggingDestinationWindow: NSWindow? { target }
        var draggingSourceOperationMask: NSDragOperation { [.copy, .link, .generic] }
        var draggingLocation: NSPoint { at }
        var draggedImageLocation: NSPoint { at }
        var draggedImage: NSImage? { nil }
        var draggingPasteboard: NSPasteboard { board }
        var draggingSource: Any? { nil }
        var draggingSequenceNumber: Int { number }
        func slideDraggedImage(to screenPoint: NSPoint) {}
        var draggingFormation: NSDraggingFormation = .default
        var animatesToDestination = false
        var numberOfValidItemsForDrop = 0
        func enumerateDraggingItems(options enumOpts: NSDraggingItemEnumerationOptions = [], for view: NSView?, classes classArray: [AnyClass], searchOptions: [NSPasteboard.ReadingOptionKey: Any] = [:], using block: @escaping (NSDraggingItem, Int, UnsafeMutablePointer<ObjCBool>) -> Void) {}
        var springLoadingHighlight: NSSpringLoadingHighlight { .none }
        func resetSpringLoading() {}
    }

    /// Files and folders dragged from the Finder and let go over the page, as the web view is told of it.
    private func drop(paths: [String], x: Double, y: Double, _ reply: @escaping Reply) {
        guard let window = app.window, !paths.isEmpty else { return reply(nil, "no window, or nothing to drop") }
        let view = host.webView
        dragNumber += 1
        // (kept until the run ends: the page reads the files after the drop, when it gets round to them)
        let board = NSPasteboard(name: NSPasteboard.Name("local.folio.reader.test.drag.\(ProcessInfo.processInfo.processIdentifier).\(dragNumber)"))
        dragBoards.append(board)
        board.clearContents()
        let urls = paths.map { URL(fileURLWithPath: $0) }
        board.writeObjects(urls.map { $0 as NSURL })
        // (the Finder also gives the old list of file names, which WebKit goes by)
        let names = NSPasteboard.PasteboardType("NSFilenamesPboardType")
        board.addTypes([names], owner: nil)
        board.setPropertyList(paths, forType: names)
        let drag = Drag(board: board, at: windowPoint(x, y), target: window, number: dragNumber)
        var entered: UInt = 0
        entered = view.draggingEntered(drag).rawValue
        settle(2) { [weak self] in
            guard let self else { return }
            let updated = view.draggingUpdated(drag).rawValue
            self.settle(2) {
                let prepared = view.prepareForDragOperation(drag)
                let performed = prepared && view.performDragOperation(drag)
                self.settle(3) {
                    view.concludeDragOperation(drag)
                    self.settle(2) {
                        reply(["entered": entered, "updated": updated, "performed": performed], nil)
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------------ reading back
    private func pasteboard() -> [String: Any] {
        let pb = host.bridge.pasteboard
        var out: [String: Any] = [
            "name": pb.name.rawValue,
            "isGeneral": pb.name == NSPasteboard.general.name,
            "changeCount": pb.changeCount,
            "types": (pb.types ?? []).map { $0.rawValue },
        ]
        if let s = pb.string(forType: .string) { out["string"] = s }
        if let urls = pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] { out["files"] = urls.map { $0.path } }
        for (key, type) in [("png", NSPasteboard.PasteboardType.png), ("tiff", NSPasteboard.PasteboardType.tiff)] {
            guard let data = pb.data(forType: type) else { continue }
            var info: [String: Any] = ["bytes": data.count, "sha256": SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()]
            if let rep = NSBitmapImageRep(data: data) {
                info["width"] = rep.pixelsWide
                info["height"] = rep.pixelsHigh
            }
            out[key] = info
        }
        return out
    }

    private func windowInfo() -> [String: Any] {
        guard let window = app.window else { return [:] }
        let view = host.webView
        return [
            "frame": ["x": window.frame.minX, "y": window.frame.minY, "width": window.frame.width, "height": window.frame.height],
            "content": ["width": view.bounds.width, "height": view.bounds.height],
            "titleBarHeight": window.frame.height - window.contentLayoutRect.height,
            "fullSizeContentView": window.styleMask.contains(.fullSizeContentView),
            "frameAutosaveName": window.frameAutosaveName,
            "backgroundColor": window.backgroundColor.hexString,
            "appearance": window.effectiveAppearance.name.rawValue,
            "titlebarAppearsTransparent": window.titlebarAppearsTransparent,
            "titleHidden": window.titleVisibility == .hidden,
            "title": window.title,
            "alpha": window.alphaValue,
            "ignoresMouseEvents": window.ignoresMouseEvents,
            "level": window.level.rawValue,
            "visible": window.isVisible,
            "occlusionVisible": window.occlusionState.contains(.visible),
            "key": window.isReallyKey,
            "actsKey": window.isKeyWindow,
            "appActive": NSApp.isActive,
            "accessory": NSApp.activationPolicy() == .accessory,
            "webViewIsFirstResponder": window.firstResponder === view,
            "fullScreen": window.styleMask.contains(.fullScreen),
            "minContentSize": ["width": window.contentMinSize.width, "height": window.contentMinSize.height],
            "backingScale": window.backingScaleFactor,
            "allowsMagnification": view.allowsMagnification,
            "allowsBackForwardNavigationGestures": view.allowsBackForwardNavigationGestures,
            "inspectable": view.isInspectable,
        ]
    }

    private func menuItems() -> [[String: Any]] {
        var out: [[String: Any]] = []
        for top in NSApp.mainMenu?.items ?? [] {
            for item in top.submenu?.items ?? [] where !item.isSeparatorItem {
                var keys = ""
                let m = item.keyEquivalentModifierMask
                if m.contains(.control) { keys += "ctrl+" }
                if m.contains(.option) { keys += "alt+" }
                if m.contains(.shift) { keys += "shift+" }
                if m.contains(.command) { keys += "cmd+" }
                out.append(["menu": top.submenu?.title ?? "", "title": item.title, "key": item.keyEquivalent.isEmpty ? "" : keys + item.keyEquivalent, "action": item.action.map { NSStringFromSelector($0) } ?? ""])
            }
        }
        return out
    }

    private static func sha256(of url: URL) -> (String, Int)? {
        guard let handle = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? handle.close() }
        var hasher = SHA256()
        var size = 0
        while let data = try? handle.read(upToCount: 4 << 20), !data.isEmpty {
            hasher.update(data: data)
            size += data.count
        }
        return (hasher.finalize().map { String(format: "%02x", $0) }.joined(), size)
    }

    private static func stat(_ url: URL) -> [String: Any] {
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) else { return ["exists": false] }
        var out: [String: Any] = ["exists": true, "isDirectory": isDir.boolValue, "path": url.path]
        if let v = try? url.resourceValues(forKeys: [.fileSizeKey, .mayShareFileContentKey, .contentModificationDateKey]) {
            out["size"] = v.fileSize ?? 0
            out["mayShareFileContent"] = v.mayShareFileContent ?? false
            if let date = v.contentModificationDate { out["modified"] = date.timeIntervalSince1970 }
        }
        if !isDir.boolValue, let handle = try? FileHandle(forReadingFrom: url) {
            let head = (try? handle.read(upToCount: 16)) ?? Data()
            try? handle.close()
            out["head"] = String(decoding: head.map { (32...126).contains($0) ? $0 : UInt8(ascii: ".") }, as: UTF8.self)
            out["headHex"] = head.map { String(format: "%02x", $0) }.joined()
        }
        return out
    }

    // ------------------------------------------------------------------ is the page kept off the network?
    private func netProbe(knock: Bool, _ reply: @escaping Reply) {
        let answer = { [weak self] in
            guard let self, let port = self.probe?.port?.rawValue else { return reply(nil, "the listener has no port") }
            reply(["port": Int(port), "connections": self.probeConnections], nil)
        }
        let knockThenAnswer = { [weak self] in
            guard knock, let self, let port = self.probe?.port else { return answer() }
            let before = self.probeConnections
            let connection = NWConnection(host: "127.0.0.1", port: port, using: .tcp)
            connection.stateUpdateHandler = { state in
                if case .ready = state { connection.send(content: Data("GET / HTTP/1.0\r\n\r\n".utf8), completion: .contentProcessed { _ in }) }
            }
            connection.start(queue: .main)
            // (answered once the listener has counted it, or after a second)
            var tries = 0
            func look() {
                tries += 1
                if self.probeConnections > before || tries > 40 {
                    connection.cancel()
                    return answer()
                }
                after(0.025, look)
            }
            look()
        }
        if probe != nil { return knockThenAnswer() }
        let parameters = NWParameters.tcp
        parameters.acceptLocalOnly = true
        parameters.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: .any)
        guard let listener = try? NWListener(using: parameters) else { return reply(nil, "no listener could be made") }
        probe = listener
        var told = false
        listener.newConnectionHandler = { [weak self] connection in
            self?.probeConnections += 1
            connection.start(queue: .main)
            connection.receive(minimumIncompleteLength: 1, maximumLength: 8192) { _, _, _, _ in
                let text = "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\nok"
                connection.send(content: Data(text.utf8), completion: .contentProcessed { _ in connection.cancel() })
            }
        }
        listener.stateUpdateHandler = { [weak self] state in
            guard !told else { return }
            switch state {
            case .ready:
                told = true
                knockThenAnswer()
            case .failed(let error):
                told = true
                self?.probe = nil
                reply(nil, "the listener failed: \(error.localizedDescription)")
            default: break
            }
        }
        listener.start(queue: .main)
    }

    // ------------------------------------------------------------------ the library snapshot, against this test's library
    /// Runs the snapshot as at launch, but on the test profile's data and into a folder of the run's.
    ///   hoursFromNow   pretend it is that much later
    ///   seed           names of older snapshots to put there first (empty folders)
    ///   build          the build of Folio that is said to be starting
    private func snapshot(_ args: [String: Any], _ reply: @escaping Reply) {
        guard let profile = options.profile else { return reply(nil, "no test profile") }
        let root = (args["root"] as? String).map { URL(fileURLWithPath: $0) } ?? options.testSnapshotsRoot ?? outDir.appendingPathComponent("snapshots", isDirectory: true)
        guard root.path.hasPrefix(outDir.path) || root == options.testSnapshotsRoot else { return reply(nil, "snapshots of a test stay in the run's folder") }
        for name in (args["seed"] as? [String]) ?? [] where Snapshots.date(of: name) != nil {
            try? FileManager.default.createDirectory(at: root.appendingPathComponent(name, isDirectory: true), withIntermediateDirectories: true)
        }
        let hours = (args["hoursFromNow"] as? NSNumber)?.doubleValue ?? 0
        let report = Snapshots.run(source: Profile.dataDirectory(for: profile), root: root, now: Date().addingTimeInterval(hours * 3600), build: args["build"] as? String)
        reply(report.dictionary, nil)
    }
}
