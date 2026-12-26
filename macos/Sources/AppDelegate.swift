// Folio for macOS: the app: one window around the web view, the menu bar, files from the Finder, quitting.

import AppKit
import WebKit

final class FolioWindow: NSWindow {
    /// A test's window: there, so that WebKit draws the page, but never in anyone's way.
    var stealth = false
    override var canBecomeKey: Bool { !stealth }
    override var canBecomeMain: Bool { !stealth }

    /// Test modes: the page is to behave as in the window one is working in, whichever app really has the keyboard.
    /// WebKit asks the window whether it is the key window, and only then lets the page see the mouse move without
    /// a button held (hover), and gives the page focus. The keyboard itself stays where it was.
    var actsKey = false
    override var isKeyWindow: Bool { actsKey || super.isKeyWindow }
    /// Whether the keyboard really is this window's.
    var isReallyKey: Bool { super.isKeyWindow }

    /// A key the page had no use for ends up here (WebKit sends it on). There is nothing more to do with it, and
    /// a beep for every such key would be a nuisance.
    override func keyDown(with event: NSEvent) {}
}

/// What lies behind the page: the window's content view. The page covers all of it, but leaves the title bar's
/// strip to it for the mouse (FolioWebView.hitTest). A press there does what a press on a title bar does: the
/// window is moved by it, and a double click zooms or minimizes it, as the person has set for all windows
/// (System Settings > Desktop & Dock). Nothing of AppKit's own acts on this view besides (it is not a view "that
/// moves the window"), so each press is acted on once.
final class Backdrop: NSView {
    /// Test modes: nothing is done, only noted.
    var dryRun = false
    /// What the presses on the strip did, or would have done.
    private(set) var presses: [String] = []
    override var mouseDownCanMoveWindow: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        guard let window else { return }
        if event.clickCount == 1 {
            presses.append("move")
            if !dryRun { window.performDrag(with: event) }
        } else if event.clickCount == 2 {
            let defaults = UserDefaults.standard
            let action = defaults.string(forKey: "AppleActionOnDoubleClick") ?? (defaults.bool(forKey: "AppleMiniaturizeOnDoubleClick") ? "Minimize" : "Maximize")
            presses.append("double click: \(action)")
            if dryRun { return }
            switch action {
            case "None": break
            case "Minimize": window.performMiniaturize(nil)
            default: window.performZoom(nil)
            }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuItemValidation {
    static let defaultColor = "#e6e3db" // (the page's plaster wall: css/app.css)
    /// Preferences the real app keeps and a test never writes: a test leaves these alone when it tidies up.
    private static let realKeys: Set<String> = ["NSWindow Frame FolioMainWindow", "lastPageColor", "clipboardFileChangeCount"]

    let options: Options
    let snapshotReport: SnapshotReport?
    private(set) var window: FolioWindow?
    private(set) var host: WebHost?
    private var driver: TestDriver?
    private var earlyFiles: [URL] = []
    private(set) var leaving = false
    private var colorSaver: Timer?
    private var colorToSave: (hex: String, key: String)?
    /// Test modes: which preferences there were when the run began (what it adds goes again when it ends).
    private var keysAtLaunch: Set<String> = []
    /// The sheet that says the page keeps stopping, while it is up.
    private var crashAlert: NSAlert?
    /// The disk is full, and this says so (startOnceThereIsRoom).
    private var roomAlert: NSAlert?
    private var waitsForRoom = false
    /// The sheet that says a file is still being saved, while it is up.
    private var savingAlert: NSAlert?
    /// Test modes: what "A file is still being saved" is answered with: "wait" or "quit" (h.native('saveOptions')).
    var quitAnswer = "wait"
    /// Test modes: how the last quit went (for the run's result).
    private(set) var quitNotes: [String: Any] = [:]
    private var activity: NSObjectProtocol?
    private var signals: [DispatchSourceSignal] = []
    /// Test modes: which menu commands were chosen (h.native('menuLog')).
    private(set) var menuLog: [String] = []

    init(options: Options, snapshotReport: SnapshotReport?) {
        self.options = options
        self.snapshotReport = snapshotReport
    }

    // ------------------------------------------------------------------ launch
    func applicationWillFinishLaunching(_ notification: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        if options.isTestMode {
            keysAtLaunch = Set((UserDefaults.standard.persistentDomain(forName: AppInfo.bundleID) ?? [:]).keys)
            // (a key press in a test must never bring up the system's own panels on the person's screen)
            UserDefaults.standard.register(defaults: ["NSDisabledCharacterPaletteMenuItem": true, "NSDisabledDictationMenuItem": true])
        }
        NSApp.mainMenu = makeMenu()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if stoppedByLockdownMode() {
            if options.isTestMode { complain("Folio: not opened: Lockdown Mode is on, and Folio's page cannot run in it") }
            cleanUp()
            exit(options.isTestMode ? 78 : 0)
        }
        let defaults = UserDefaults.standard
        let colorKey = Profile.defaultsKey("lastPageColor", profile: options.profile)
        let lastHex = options.isTestMode ? nil : defaults.string(forKey: colorKey)
        let outDir = options.selftestDir ?? options.outDir

        let host = WebHost(options: options, outDir: outDir, lastColor: lastHex)
        self.host = host
        let window = makeWindow(around: host.webView, color: NSColor(hex: lastHex ?? "") ?? NSColor(hex: Self.defaultColor) ?? .windowBackgroundColor)
        self.window = window
        host.window = window
        host.onNote = { [options] line in
            if options.forwardConsole { print("[folio] \(line)") } else { FileHandle.standardError.write(Data("Folio: \(line)\n".utf8)) }
        }
        host.onPageColor = { [weak self] color, hex in self?.pageColor(color, hex: hex, key: colorKey) }
        host.onCannotStart = { [weak self] why in self?.cannotStart(why) }
        host.onGaveUp = { [weak self] in self?.pageKeepsStopping() }
        host.onDidNotStart = { [weak self] why, found in self?.pageDidNotStart(why, found) }
        host.bridge.saves.onChange = { [weak self] in self?.savesChanged() }
        host.setTopInset(window.frame.height - window.contentLayoutRect.height)
        listenForHandOvers()

        if options.isTestMode, let outDir {
            // (a test's timers must not be slowed down because nobody is looking)
            activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiatedAllowingIdleSystemSleep], reason: "Folio test run")
            let driver = TestDriver(app: self, host: host, options: options, outDir: outDir)
            self.driver = driver
            host.onConsole = { [weak driver] level, text in driver?.noteConsole(level: level, text: text) }
        }
        host.onReady = { [weak self] in
            guard let self else { return }
            // (the page is up after all: the sheet that offered to try again has nothing left to offer)
            if let alert = self.crashAlert, let sheet = self.window?.attachedSheet, sheet === alert.window { self.window?.endSheet(sheet, returnCode: .cancel) }
            if !self.options.isTestMode { self.host?.tellVoice(NSWorkspace.shared.isVoiceOverEnabled) }
            self.driver?.pageReady()
        }
        if !options.isTestMode {
            voiceWatch = NSWorkspace.shared.observe(\.isVoiceOverEnabled) { [weak self] _, _ in
                onMain { self?.host?.tellVoice(NSWorkspace.shared.isVoiceOverEnabled) }
            }
        }

        host.bridge.cleanClipboardFiles()
        host.open(options.files + earlyFiles)
        earlyFiles = []

        if options.isTestMode {
            // The Edit menu's commands go to "whatever has the keyboard", which AppKit looks for in the key window.
            // A test's window never is the key window when the test runs unseen, and need not be when it runs in
            // an ordinary window (--show: macOS decides whether the app may come to the front; with the screen
            // locked it may not). So in a test they are told outright where to go: Cut, Copy, Paste and Select
            // All to the page, which is who answers them. (Undo and Redo come to this object: takeBack.)
            let edit = NSApp.mainMenu?.items.first { $0.submenu?.title == "Edit" }?.submenu
            let ofThePage: Set<Selector> = [#selector(NSText.cut(_:)), #selector(NSText.copy(_:)), #selector(NSText.paste(_:)), #selector(NSText.selectAll(_:))]
            for item in edit?.items ?? [] {
                guard let action = item.action, item.target !== self else { continue }
                item.target = ofThePage.contains(action) ? host.webView : window
            }
        }
        if options.stealth {
            // WebKit draws a page only while its window is on screen and not covered: so the window is there, in
            // front of everything, but all but invisible, deaf to the mouse, and never the one that is typed into.
            window.orderFrontRegardless()
        } else {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate()
        }
        window.makeFirstResponder(host.webView)
        startOnceThereIsRoom()

        for sig in [SIGTERM, SIGINT] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            // (not from in here: quitting waits in a run loop of its own, and while a block of the main queue is
            // waiting, the main queue hands out no other: see onMain)
            source.setEventHandler { [weak self] in
                onMain {
                    // (told so while it is leaving already, it no longer waits for a file that is still being written)
                    if let self, self.leaving { self.quitAnyway() } else { NSApp.terminate(nil) }
                }
            }
            source.resume()
            signals.append(source)
        }
    }

    private func makeWindow(around webView: WKWebView, color: NSColor) -> FolioWindow {
        // The page fills the whole window, the title bar's strip included: the room's wall and light run on
        // behind the three buttons, whatever lamp is lit. The strip itself stays the title bar's (the window is
        // moved by it, a double click zooms), and the page keeps clear of it (WebHost.setTopInset). The window is
        // as high as it was when the page ended below the title bar: the page has the same room under it.
        let bar = WebHost.titleBarHeight
        let content = NSRect(x: 0, y: 0, width: 1280, height: 860 + bar)
        let w = FolioWindow(contentRect: content, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        w.stealth = options.stealth
        w.actsKey = options.isTestMode
        w.title = "Study Shelf"
        w.titleVisibility = .hidden
        w.titlebarAppearsTransparent = true
        // (what shows before the page has drawn, and behind it when the window is pulled larger)
        w.backgroundColor = color
        w.appearance = NSAppearance(named: color.luminance < 0.35 ? .darkAqua : .aqua)
        w.isReleasedWhenClosed = false
        w.isRestorable = false
        w.tabbingMode = .disallowed
        w.contentMinSize = NSSize(width: 900, height: 600 + bar)
        w.collectionBehavior = [.fullScreenPrimary]
        w.delegate = self

        let container = Backdrop(frame: content)
        container.dryRun = options.isTestMode
        container.autoresizesSubviews = true
        webView.frame = container.bounds
        webView.autoresizingMask = [.width, .height]
        container.addSubview(webView)
        w.contentView = container

        w.center()
        if options.stealth {
            w.alphaValue = 0.01
            w.ignoresMouseEvents = true
            w.hasShadow = false
            w.isExcludedFromWindowsMenu = true
            w.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
            // above whatever the person at the computer brings to the front: covered, the page would stop drawing
            w.level = .screenSaver
        } else if !options.isTestMode {
            // where it stood last time, from then on kept as it is moved. Every library has its own place: a
            // named library, opened in a window, does not move the real one's.
            let name = Profile.frameName(for: options.profile)
            w.setFrameUsingName(name)
            w.setFrameAutosaveName(name)
        }
        return w
    }

    /// The page's wall was painted, or a lamp came on: the window is of the same colour, so the title bar is too.
    private func pageColor(_ color: NSColor, hex: String, key: String) {
        guard let window else { return }
        window.backgroundColor = color
        host?.webView.underPageBackgroundColor = color
        let name: NSAppearance.Name = color.luminance < 0.35 ? .darkAqua : .aqua
        if window.appearance?.name != name { window.appearance = NSAppearance(named: name) }
        guard !options.isTestMode else { return }
        // (while a colour eases over, only where it ends is worth keeping)
        colorSaver?.invalidate()
        colorToSave = (hex, key)
        colorSaver = after(0.6) { [weak self] in self?.saveColor() }
    }

    private func saveColor() {
        colorSaver?.invalidate()
        colorSaver = nil
        guard let color = colorToSave else { return }
        colorToSave = nil
        UserDefaults.standard.set(color.hex, forKey: color.key)
    }

    // ------------------------------------------------------------------ files from the Finder
    func application(_ application: NSApplication, open urls: [URL]) {
        let files = urls.filter { $0.isFileURL }
        // (a test takes no files from outside, unless it was started to: --accept-files)
        guard !files.isEmpty, !options.isTestMode || options.acceptFiles else { return }
        if let host { host.open(files) } else { earlyFiles += files }
        if let window, !window.isVisible, !options.stealth { window.makeKeyAndOrderFront(nil) }
    }

    // ------------------------------------------------------------------ the window
    func windowDidBecomeKey(_ notification: Notification) {
        guard let window, let view = host?.webView, window.attachedSheet == nil else { return }
        if window.firstResponder !== view { window.makeFirstResponder(view) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    /// A second Folio was started on the library this one has open, with files to open. It passes them on and
    /// leaves (main.swift: HandOver); here they arrive, and it is told so.
    private func listenForHandOvers() {
        guard !options.isTestMode || options.acceptFiles else { return }
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(handedOver(_:)), name: HandOver.noteName(for: getpid()), object: nil, suspensionBehavior: .deliverImmediately)
    }

    @objc private func handedOver(_ note: Notification) {
        guard let token = note.userInfo?["token"] as? String, let paths = note.userInfo?["paths"] as? [String] else { return }
        // (files and folders that are there, by their full paths; nothing else is taken from such a note)
        let urls = paths.filter { $0.hasPrefix("/") && FileManager.default.fileExists(atPath: $0) }.map { URL(fileURLWithPath: $0) }
        DistributedNotificationCenter.default().postNotificationName(HandOver.answerName, object: token, userInfo: nil, deliverImmediately: true)
        if !urls.isEmpty { application(NSApp, open: urls) }
    }

    /// Closing the window is quitting. While a file is still on its way to its place, the window stays until that
    /// is settled (applicationShouldTerminate), so that what there is to say can be said on it.
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        guard sender === window, !leaving, let host, host.bridge.saves.count > 0 else { return true }
        onMain { NSApp.terminate(nil) }
        return false
    }

    // In full screen there is no title bar over the page; out of it there is again.
    func windowWillEnterFullScreen(_ notification: Notification) { host?.setTopInset(0) }
    func windowDidExitFullScreen(_ notification: Notification) {
        guard let window else { return }
        host?.setTopInset(window.frame.height - window.contentLayoutRect.height)
    }
    func windowDidFailToEnterFullScreen(_ window: NSWindow) { windowDidExitFullScreen(Notification(name: NSWindow.didExitFullScreenNotification)) }

    // ------------------------------------------------------------------ when the page cannot be shown
    /// On a full disk WebKit can open neither the library nor the settings (it has to write for that), and takes the settings
    /// for empty until the app is quit: the next change would then be written over all of them. So nothing is loaded before
    /// there is room. It is said, and looked at again every three seconds.
    private func startOnceThereIsRoom() {
        guard let host, !leaving else { return }
        if Profile.hasRoom(for: options.profile) {
            if let sheet = window?.attachedSheet, let alert = roomAlert, sheet === alert.window { window?.endSheet(sheet, returnCode: .cancel) }
            roomAlert = nil
            return host.start()
        }
        after(3) { [weak self] in self?.startOnceThereIsRoom() }
        guard !waitsForRoom else { return }
        waitsForRoom = true
        host.onNote?("the disk is full: the library is not opened before there is room")
        guard !options.isTestMode, let window else { return }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "This disk is full."
        alert.informativeText = "Study Shelf needs a little room on it to open your library. Nothing in it is lost. Make some room, and Study Shelf goes on by itself."
        alert.addButton(withTitle: "Quit")
        roomAlert = alert
        alert.beginSheetModal(for: window) { response in
            if response == .alertFirstButtonReturn { NSApp.terminate(nil) }
        }
    }

    /// The rule that keeps the page off the network could not be put in place: the page was not loaded. Said, with
    /// the choice to try once more.
    private func cannotStart(_ why: String) {
        if options.isTestMode {
            driver?.pageCannotStart(why)
            return
        }
        guard let window, let host else { return }
        let alert = NSAlert()
        alert.alertStyle = .critical
        alert.messageText = "Study Shelf cannot open its page."
        alert.informativeText = "The rule that keeps the page off the network could not be put in place (\(why)), and Study Shelf does not show the page without it. Your library has not been touched."
        alert.addButton(withTitle: "Try Again")
        alert.addButton(withTitle: "Quit")
        alert.beginSheetModal(for: window) { response in
            if response == .alertFirstButtonReturn { host.start() } else { NSApp.terminate(nil) }
        }
    }

    /// Lockdown Mode switches off what Folio's page is made of (WebHost.systemLockdown). It is a protection the
    /// person chose, and Folio leaves it as it is: it says why it cannot run, and that excluding an app from that
    /// mode is the person's own to do in System Settings, and quits. → true: Folio is not to open.
    private func stoppedByLockdownMode() -> Bool {
        let pretend = options.pretendLockdown
        guard pretend != nil || WebHost.systemLockdown else { return false }
        // (a test may load the page all the same, to see what the app says when it does not come up: "locked")
        if options.isTestMode { return pretend != "locked" }
        NSApp.activate()
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "Study Shelf cannot run in Lockdown Mode."
        alert.informativeText = "This Mac is in Lockdown Mode. It switches off what Study Shelf's page is made of: WebGL, which draws the books, and IndexedDB, which keeps the library. Study Shelf does not take itself out of Lockdown Mode. If you want to use it all the same, that is yours to set: in System Settings, under Privacy & Security, Lockdown Mode lets you exclude an app. Your library has not been touched."
        alert.addButton(withTitle: "Quit")
        alert.runModal()
        return true
    }

    /// The page was loaded and has not come up. Said, with what is known of why, and the choice to try once more.
    private func pageDidNotStart(_ why: String, _ found: [String: Any]) {
        if options.isTestMode {
            driver?.pageDidNotStart(why, found)
            return
        }
        guard let window, let host, crashAlert == nil, window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.alertStyle = .warning
        let shut = (found["waits"] as? String).map { !$0.isEmpty } ?? false
        if shut {
            alert.messageText = "Study Shelf cannot open your library."
            alert.informativeText = "\(why.prefix(1).uppercased() + why.dropFirst()). There is room on the disk, so it is not that. Study Shelf goes on trying, and has changed nothing. Should it stay like this after a restart of the Mac, one of the snapshots Study Shelf keeps of the library can be brought back: a note beside them says how."
        } else {
            alert.messageText = "Study Shelf's page did not start."
            alert.informativeText = "\(why.prefix(1).uppercased() + why.dropFirst()). Your library has not been touched."
        }
        alert.addButton(withTitle: "Try Again")
        alert.addButton(withTitle: "Quit")
        if shut { alert.addButton(withTitle: "Show Snapshots") }
        crashAlert = alert
        alert.beginSheetModal(for: window) { [weak self] response in
            self?.crashAlert = nil
            if response == .alertFirstButtonReturn { host.load() } else if response == .alertSecondButtonReturn { NSApp.terminate(nil) } else if response == .alertThirdButtonReturn { self?.showSnapshots(nil) }
        }
    }

    /// The page's process ended four times within a minute and was not started a fifth time.
    private func pageKeepsStopping() {
        driver?.pageGaveUp()
        guard !options.isTestMode, let window, let host, crashAlert == nil else { return }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "Study Shelf's page keeps stopping."
        alert.informativeText = "It was started again three times and stopped each time. Your books and what you wrote in them are kept outside the page. Study Shelf tries once more by itself in a minute."
        alert.addButton(withTitle: "Try Again")
        alert.addButton(withTitle: "Quit")
        crashAlert = alert
        alert.beginSheetModal(for: window) { [weak self] response in
            self?.crashAlert = nil
            if response == .alertFirstButtonReturn { host.tryAgain() } else if response == .alertSecondButtonReturn { NSApp.terminate(nil) }
        }
    }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    // ------------------------------------------------------------------ quitting
    /// The page saves when it is put away (its own "pagehide"); here it is asked outright, and given three seconds.
    /// Then whatever file is still on its way to the place chosen for it is waited for, as long as it takes.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !leaving, let host else { return .terminateNow }
        leaving = true
        saveColor()
        let began = Date()
        host.flush(leaving: true) { [weak self] saved in
            guard let self else { return }
            let ms = (Date().timeIntervalSince(began) * 1000).rounded()
            if !saved { host.onNote?("the page did not say that everything is saved (it had three seconds)") }
            self.quitNotes["flushed"] = saved
            self.waitForSaves {
                // (a test that was still running when the app was told to quit has failed, unless it asked for it)
                let status = self.driver?.appIsQuitting(savedInMilliseconds: ms, notes: self.quitNotes)
                self.cleanUp()
                if let status, status != 0 { exit(status) }
                self.mayGo = true
                NSApp.reply(toApplicationShouldTerminate: true)
                // (all is saved. Should AppKit not end the app after all, it ends itself: one that stays can be neither used nor quit)
                after(2) { exit(0) }
            }
        }
        return .terminateLater
    }

    /// The driver is done: the same leave-taking, then out with the test's verdict.
    func leave(status: Int32) {
        guard !leaving, let host else { exit(status) }
        leaving = true
        host.flush(leaving: true) { [weak self] _ in
            guard let self else { exit(status) }
            self.waitForSaves {
                self.cleanUp()
                exit(status)
            }
        }
    }

    /// All is saved: nothing holds the app back any more.
    fileprivate var mayGo = false
    private var afterSaves: (() -> Void)?

    /// `then` once no file is on its way any more. After a moment of waiting the person is told what the wait is
    /// for, and may quit at once instead: then the writing is called off and what was written of the file is removed.
    private func waitForSaves(_ then: @escaping () -> Void) {
        guard let host, host.bridge.saves.count > 0 else { return then() }
        let began = Date()
        quitNotes["waitedForSaves"] = host.bridge.saves.names
        afterSaves = { [weak self] in
            self?.quitNotes["waitedForSavesMilliseconds"] = (Date().timeIntervalSince(began) * 1000).rounded()
            // (the page could be used all the while: what was done in it is saved too, and a file it has handed over
            // since is waited for as well)
            host.flush(leaving: true) { _ in
                if let self, !self.waitsNoMore { self.waitForSaves(then) } else { then() }
            }
        }
        if options.isTestMode {
            if quitAnswer == "quit" { quitAnyway() }
            return
        }
        askedAboutSaves = false
        after(1.5) { [weak self] in self?.askOnceItIsFree() }
    }

    /// (Saves.onChange) One file fewer, or one more, is on its way.
    private func savesChanged() {
        guard let host, host.bridge.saves.count == 0, let then = afterSaves else { return }
        afterSaves = nil
        if let alert = savingAlert, let sheet = window?.attachedSheet, sheet === alert.window { window?.endSheet(sheet, returnCode: .cancel) }
        then()
    }

    /// The question comes by itself once, as soon as no other sheet is in its way; after "Wait" only when quitting is asked for again.
    private func askOnceItIsFree() {
        guard afterSaves != nil, !askedAboutSaves else { return }
        askAboutSaves()
        if !askedAboutSaves { after(0.5) { [weak self] in self?.askOnceItIsFree() } }
    }

    private var askedAboutSaves = false
    /// (tests) Command-Q is to quit, not only to be noted.
    var quitsForReal = false
    private var voiceWatch: NSKeyValueObservation?
    fileprivate func askAboutSaves() {
        guard !options.isTestMode, afterSaves != nil, savingAlert == nil, let host, let window, window.isVisible, window.attachedSheet == nil else { return }
        askedAboutSaves = true
        let names = host.bridge.saves.names
        let alert = NSAlert()
        alert.messageText = names.count == 1 ? "“\(names[0])” is still being saved." : "\(names.count) files are still being saved."
        alert.informativeText = "Study Shelf quits as soon as that is done. If you quit now, what has been written so far is removed and nothing is saved."
        alert.addButton(withTitle: "Wait")
        alert.addButton(withTitle: "Quit Now")
        savingAlert = alert
        alert.beginSheetModal(for: window) { [weak self] response in
            self?.savingAlert = nil
            if response == .alertSecondButtonReturn { self?.quitAnyway() }
        }
    }

    private var waitsNoMore = false
    private func quitAnyway() {
        waitsNoMore = true
        guard afterSaves != nil, let host else { return }
        quitNotes["savesCancelled"] = host.bridge.saves.names
        host.cancelSaves()
        // (a writer that is stuck in the system and cannot be called off is not waited for beyond this)
        after(5) { [weak self] in
            guard let self, let then = self.afterSaves else { return }
            self.afterSaves = nil
            then()
        }
    }

    private func cleanUp() {
        host?.uploads.removeAll()
        host?.bridge.endTest()
        driver?.endTest()
        // (this run's folder of files on their way)
        try? FileManager.default.removeItem(at: Paths.run(test: options.isTestMode))
        if options.isTestMode { forgetTestPreferences() }
        if let activity { ProcessInfo.processInfo.endActivity(activity) }
    }

    /// A test runs under the real app's name, so what AppKit and WebKit note down on their own during a test
    /// (where a system panel stood, a choice in a menu) would land in the real app's preferences. What was not
    /// there when the run began goes again when it ends. Never the real app's own keys, should that one be
    /// running beside the test and have written them meanwhile, and nothing that was there before is changed.
    private func forgetTestPreferences() {
        let defaults = UserDefaults.standard
        defaults.synchronize()
        let now = Set((defaults.persistentDomain(forName: AppInfo.bundleID) ?? [:]).keys)
        let added = now.subtracting(keysAtLaunch).subtracting(Self.realKeys).filter { !$0.hasPrefix("profile.") && !$0.hasPrefix("NSWindow Frame FolioMainWindow") && !$0.hasPrefix("NSNav") && $0 != "NSOSPLastRootDirectory" }
        for key in added { defaults.removeObject(forKey: key) }
        if !added.isEmpty { defaults.synchronize() }
        testPreferencesRemoved = added.sorted()
    }
    /// (tests) What forgetTestPreferences took away.
    private(set) var testPreferencesRemoved: [String] = []

    // ------------------------------------------------------------------ the menu bar
    private func makeMenu() -> NSMenu {
        let bar = NSMenu()
        @discardableResult
        func menu(_ title: String, _ fill: (NSMenu) -> Void) -> NSMenu {
            let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            let m = NSMenu(title: title)
            fill(m)
            item.submenu = m
            bar.addItem(item)
            return m
        }
        @discardableResult
        func mine(_ m: NSMenu, _ title: String, _ action: Selector, _ key: String = "", _ mask: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
            let item = m.addItem(withTitle: title, action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = mask
            item.target = self
            return item
        }

        // Every command with a key goes through this object: a test can then see which ones a key press reached
        // (h.native('menuLog')), and in a test the ones that would take the window away only say so.
        menu("Study Shelf") { m in
            mine(m, "About Study Shelf", #selector(showAbout(_:)))
            m.addItem(.separator())
            mine(m, "Settings…", #selector(showSettings(_:)), ",")
            m.addItem(.separator())
            mine(m, "Hide Study Shelf", #selector(hideApp(_:)), "h")
            mine(m, "Hide Others", #selector(hideOthers(_:)), "h", [.command, .option])
            mine(m, "Show All", #selector(showAll(_:)))
            m.addItem(.separator())
            mine(m, "Quit Study Shelf", #selector(quitApp(_:)), "q")
        }
        menu("File") { m in
            mine(m, "Add Books…", #selector(addBooks(_:)), "o")
            m.addItem(.separator())
            mine(m, "Back Up Library…", #selector(backUpLibrary(_:)))
            mine(m, "Show Library Snapshots in Finder", #selector(showSnapshots(_:)))
            m.addItem(.separator())
            mine(m, "Close Window", #selector(closeWindow(_:)), "w")
        }
        menu("Edit") { m in
            mine(m, "Undo", #selector(undoEdit(_:)), "z")
            mine(m, "Redo", #selector(redoEdit(_:)), "z", [.command, .shift])
            m.addItem(.separator())
            // (to whatever has the keyboard: the page's text fields, a panel's)
            m.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
            m.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
            m.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
            m.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        }
        menu("View") { m in
            mine(m, "Reload", #selector(reloadPage(_:)), "r")
            m.addItem(.separator())
            mine(m, "Enter Full Screen", #selector(toggleFullScreen(_:)), "f", [.control, .command])
        }
        NSApp.windowsMenu = menu("Window") { m in
            mine(m, "Minimize", #selector(minimizeWindow(_:)), "m")
            mine(m, "Zoom", #selector(zoomWindow(_:)))
        }
        return bar
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        switch item.action {
        case #selector(toggleFullScreen(_:)):
            item.title = window?.styleMask.contains(.fullScreen) == true ? "Exit Full Screen" : "Enter Full Screen"
            return window != nil
        case #selector(addBooks(_:)), #selector(backUpLibrary(_:)), #selector(showSettings(_:)):
            return host?.isReady == true && window?.attachedSheet == nil
        case #selector(closeWindow(_:)), #selector(minimizeWindow(_:)), #selector(zoomWindow(_:)), #selector(reloadPage(_:)):
            return window != nil
        default:
            return true
        }
    }

    private func chose(_ what: String) {
        if options.isTestMode { menuLog.append(what) }
    }

    /// Folio > Settings…: the page's own settings, the ones behind its gear button (js/ui-panel.js: openSettings).
    @objc func showSettings(_ sender: Any?) {
        chose("settings")
        let js = """
        (() => {
          const ui = window.folio && window.folio.ui;
          if (!ui || ui.panelMode === 'settings') return;
          if (typeof ui.openSettings === 'function') ui.openSettings();
          else { const b = document.getElementById('settings-btn'); if (b) b.click(); }
        })(); void 0
        """
        host?.webView.evaluateJavaScript(js, completionHandler: nil)
    }

    /// Edit > Undo and Redo. A stroke, a mark, a review's last answer are the page's to take back, and Command-Z, which the
    /// page has before the menu does, takes them back. Chosen with the mouse the command comes here, and so does a
    /// Command-Z that the page has left alone (in a text field): the page is asked as if the key had been pressed, and
    /// what it does not take is the system's undo of what was typed.
    @objc func undoEdit(_ sender: Any?) { takeBack(again: false, sender) }
    @objc func redoEdit(_ sender: Any?) { takeBack(again: true, sender) }

    private func takeBack(again: Bool, _ sender: Any?) {
        chose(again ? "redo" : "undo")
        // (to who has the keyboard; a test's window need not be the key window, so there it is told outright)
        let typed = { [weak self] in
            _ = NSApp.sendAction(Selector((again ? "redo:" : "undo:")), to: self?.options.isTestMode == true ? self?.window : nil, from: sender)
        }
        // (a panel or a sheet that has the keyboard has an undo of its own)
        guard let host, host.isReady, options.isTestMode || NSApp.keyWindow === window else { return typed() }
        host.webView.evaluateJavaScript("!!(window.__folioNativeInternal && window.__folioNativeInternal.takeBack(\(again)))") { taken, _ in
            if taken as? Bool != true { typed() }
        }
    }

    /// File > Add Books…: the page's own "Add books" (js/main.js: pickFiles), whose file chooser ends in addFiles.
    @objc func addBooks(_ sender: Any?) {
        chose("addBooks")
        host?.webView.evaluateJavaScript("window.folio && window.folio.pickFiles(); void 0", completionHandler: nil)
    }

    /// File > Back Up Library…: the page's own backup (js/main.js: backUp), whose file comes to a save panel.
    @objc func backUpLibrary(_ sender: Any?) {
        chose("backUpLibrary")
        host?.webView.evaluateJavaScript("window.folio && window.folio.backUp(); void 0", completionHandler: nil)
    }

    @objc func showSnapshots(_ sender: Any?) {
        chose("showSnapshots")
        guard !options.isTestMode else { return }
        let dir = Paths.ensure(Paths.snapshots)
        Snapshots.writeReadme(in: dir, source: Profile.dataDirectory(for: nil))
        NSWorkspace.shared.open(dir)
    }

    @objc func reloadPage(_ sender: Any?) {
        chose("reload")
        // (a test's script lives in the page: a reload would end it, so there it is only noted)
        if driver?.running == true { return }
        loadAnew()
    }

    private var loadingAnew = false
    /// The page saves first, as when the app leaves: WebKit calls off what a page that is loaded anew was still writing.
    func loadAnew() {
        guard let host, !loadingAnew else { return }
        loadingAnew = true
        host.flush(leaving: true) { [weak self] _ in
            self?.loadingAnew = false
            host.reload()
        }
    }

    @objc func toggleFullScreen(_ sender: Any?) {
        chose("toggleFullScreen")
        guard !options.isTestMode else { return }
        window?.toggleFullScreen(sender)
    }

    @objc func hideApp(_ sender: Any?) {
        chose("hide")
        guard !options.isTestMode else { return }
        NSApp.hide(sender)
    }

    @objc func hideOthers(_ sender: Any?) {
        chose("hideOthers")
        guard !options.isTestMode else { return }
        NSApp.hideOtherApplications(sender)
    }

    @objc func showAll(_ sender: Any?) {
        chose("showAll")
        guard !options.isTestMode else { return }
        NSApp.unhideAllApplications(sender)
    }

    @objc func quitApp(_ sender: Any?) {
        chose("quit")
        guard !options.isTestMode || quitsForReal else { return }
        NSApp.terminate(sender)
    }

    @objc func closeWindow(_ sender: Any?) {
        chose("close")
        guard !options.isTestMode else { return }
        (NSApp.keyWindow ?? window)?.performClose(sender)
    }

    @objc func minimizeWindow(_ sender: Any?) {
        chose("minimize")
        guard !options.isTestMode else { return }
        (NSApp.keyWindow ?? window)?.performMiniaturize(sender)
    }

    @objc func zoomWindow(_ sender: Any?) {
        chose("zoom")
        guard !options.isTestMode else { return }
        (NSApp.keyWindow ?? window)?.performZoom(sender)
    }

    @objc func showAbout(_ sender: Any?) {
        chose("about")
        guard !options.isTestMode else { return }
        let credits = NSAttributedString(
            string: "A bookshelf and reader for your own PDF, EPUB and text files.\nEverything stays on this Mac.",
            attributes: [.font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize), .foregroundColor: NSColor.secondaryLabelColor]
        )
        NSApp.orderFrontStandardAboutPanel(options: [.credits: credits])
    }
}

/// The app itself. While it is leaving, with the page still saving or a file still being written, AppKit takes a second
/// wish to quit (Command-Q once more, the Dock) as an order to end at once and asks nobody: what was just typed would be
/// lost, and a file would stay half written. So that wish is not passed on: the app is on its way out. Whoever does not
/// want to wait for a file has "Quit Now" on the sheet that says so, and the wish brings that sheet back.
/// Once all is saved AppKit itself calls this once more, to end the app (after the Dock's Quit for one, not after a
/// call from a script): that one has to pass, or the app stays for ever, and no Command-Q ends it.
final class FolioApp: NSApplication {
    override func terminate(_ sender: Any?) {
        if let mine = delegate as? AppDelegate, mine.leaving, !mine.mayGo { return mine.askAboutSaves() }
        super.terminate(sender)
    }
}
