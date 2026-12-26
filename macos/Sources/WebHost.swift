// Folio for macOS: the web view and everything WebKit asks of its owner: which navigations are allowed (only
// folio://app), downloads (the page's own "save this file" is an <a download>), file choosers, a crashed page.

import AppKit
import UniformTypeIdentifiers
import WebKit

/// The web view. The menu a web page gets under the right mouse button is pared down to what belongs in an app.
final class FolioWebView: WKWebView {
    var noMenus = false
    /// A test nobody watches: the page hears nothing of the real mouse. WebKit learns where the mouse is through
    /// tracking areas on the view; such a test's view takes none (they are made while the view itself is, hence a
    /// class-wide switch), so that the person at the computer, passing over the invisible window, does not hover
    /// over things in the page the test is looking at. The script's own mouse events are handed to the view directly.
    static var deafToRealMouse = false

    override func addTrackingArea(_ trackingArea: NSTrackingArea) {
        if Self.deafToRealMouse { return }
        super.addTrackingArea(trackingArea)
    }

    /// How many points at the top of the view lie under the window's title bar (the page fills the whole window).
    /// There the mouse is the title bar's: the window is moved by it, a double click zooms it. A web view keeps
    /// every click on itself for its page (it never lets a click move the window), so without this the window
    /// could not be taken by its top edge any more.
    var titleStrip: CGFloat = 0

    /// What moves the page's wheel, which its events do not say: "fingers" (two, set on the trackpad anew), "glide" (they
    /// have let go, and it only runs on), "notch" (a mouse's wheel), "" (something else). Said whenever it changes, before
    /// the event itself. The page turns one leaf for a flick, and not one more for every bit it glides on (js/main.js: wheelBy).
    var onWheel: ((String) -> Void)?
    /// What was said last; nil: the page is new and has heard nothing yet.
    var wheelIs: String?

    override func scrollWheel(with event: NSEvent) {
        let now = !event.hasPreciseScrollingDeltas ? "notch" : !event.momentumPhase.isEmpty ? "glide" : !event.phase.isEmpty ? "fingers" : ""
        if now != wheelIs || event.phase.contains(.began) {
            wheelIs = now
            onWheel?(now)
        }
        super.scrollWheel(with: event)
    }

    /// A tablet's pen (or a pencil on an iPad used as a second display) comes to the page as a mouse, without its pressure and
    /// tilt: they are said before the event itself (js/main.js: penBy), and once more when the mouse is a mouse again.
    var onPen: ((String) -> Void)?
    private var penIs = false
    private var eraserIs = false

    private func tellPen(_ event: NSEvent) {
        guard event.subtype == .tabletPoint else {
            if event.subtype == .tabletProximity { noteEnd(event) }
            if penIs { onPen?("null") }
            penIs = false
            return
        }
        penIs = true
        // (0 upright to 1 lying flat, on two axes; both 0: the tablet does not say, or it stands upright)
        let lean = min(1, hypot(event.tilt.x, event.tilt.y))
        let height = lean > 0 ? String(format: "%.3f", Double.pi / 2 * (1 - Double(lean))) : "null"
        onPen?(String(format: "%.4f", max(0, min(1, event.pressure))) + ", \(height), \(eraserIs)")
    }

    private func noteEnd(_ event: NSEvent) { eraserIs = event.isEnteringProximity && event.pointingDeviceType == .eraser }

    override func tabletProximity(with event: NSEvent) {
        noteEnd(event)
        super.tabletProximity(with: event)
    }

    /// The keys of the menu bar that the page has no use for (shim.js: notThePages) go there at once. WebKit would ask the
    /// page first and send them on when it has answered: a page that is busy would keep Command-Q waiting.
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.type == .keyDown, event.modifierFlags.intersection([.command, .shift, .option, .control]) == .command,
           let key = event.charactersIgnoringModifiers?.lowercased(), ["q", "w", "h", "m", "r", ","].contains(key),
           NSApp.mainMenu?.performKeyEquivalent(with: event) == true { return true }
        return super.performKeyEquivalent(with: event)
    }

    override func mouseDown(with event: NSEvent) {
        tellPen(event)
        super.mouseDown(with: event)
    }

    override func mouseDragged(with event: NSEvent) {
        tellPen(event)
        super.mouseDragged(with: event)
    }

    override func mouseUp(with event: NSEvent) {
        tellPen(event)
        super.mouseUp(with: event)
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        if titleStrip > 0, let superview {
            let p = convert(point, from: superview)
            let fromTop = isFlipped ? p.y : bounds.height - p.y
            if fromTop >= 0, fromTop < titleStrip, p.x >= 0, p.x <= bounds.width { return nil }
        }
        return super.hitTest(point)
    }
    private static let unwanted: Set<String> = [
        "WKMenuItemIdentifierReload", "WKMenuItemIdentifierGoBack", "WKMenuItemIdentifierGoForward",
        "WKMenuItemIdentifierOpenLink", "WKMenuItemIdentifierOpenLinkInNewWindow", "WKMenuItemIdentifierDownloadLinkedFile",
        "WKMenuItemIdentifierOpenImageInNewWindow", "WKMenuItemIdentifierDownloadImage", "WKMenuItemIdentifierOpenFrameInNewWindow",
        "WKMenuItemIdentifierOpenMediaInNewWindow", "WKMenuItemIdentifierDownloadMedia", "WKMenuItemIdentifierShareMenu",
        "WKMenuItemIdentifierSearchWeb", "WKMenuItemIdentifierAddHighlightToCurrentQuickNote", "WKMenuItemIdentifierAddHighlightToNewQuickNote",
    ]

    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        if noMenus {
            menu.removeAllItems()
            return
        }
        for item in menu.items where Self.unwanted.contains(item.identifier?.rawValue ?? "") { menu.removeItem(item) }
        // (no rules left at the ends, nor two in a row)
        var last: NSMenuItem?
        for item in menu.items {
            if item.isSeparatorItem && (last == nil || last?.isSeparatorItem == true) { menu.removeItem(item) } else { last = item }
        }
        if let end = menu.items.last, end.isSeparatorItem { menu.removeItem(end) }
    }
}

final class WebHost: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, BridgeHost {
    let options: Options
    let uploads: Uploads
    let scheme: SchemeHandler
    let bridge: Bridge
    let webView: FolioWebView
    private let content: WKUserContentController
    weak var window: NSWindow?

    /// The page's background changed: the window follows.
    var onPageColor: ((NSColor, String) -> Void)?
    /// The app in the page is up and has drawn (after every load).
    var onReady: (() -> Void)?
    var onConsole: ((String, String) -> Void)?
    var onNote: ((String) -> Void)?

    /// The rule that keeps the page off the network could not be put in place, twice: nothing was loaded.
    var onCannotStart: ((String) -> Void)?
    /// The page's process ended for the fourth time within a minute and was not started again.
    var onGaveUp: (() -> Void)?
    /// The page was loaded and has not come up within `startLimit`: why, as far as can be told.
    var onDidNotStart: ((String, [String: Any]) -> Void)?
    /// How long a loaded page has to come up (it takes a second or two; a large library a few more).
    var startLimit: TimeInterval = 30
    private var startWatch: Timer?

    private(set) var isReady = false
    private(set) var offline = false
    /// How many attempts it took to put the offline rule in place (1; 2 when the first folder was no good).
    private(set) var offlineRuleTries = 0
    private var waitingFiles: [URL] = []
    private var hint: (accept: String, multiple: Bool, directory: Bool, at: Date)?
    /// Test modes: what the next file choosers answer with, in turn.
    var queuedChoices: [[URL]] = []
    private(set) var choosersAsked = 0
    private var downloads: [ObjectIdentifier: (download: WKDownload, temp: URL, dest: URL, ticket: Saves.Ticket)] = [:]
    private let downloadsDir: URL
    private var crashes: [Date] = []
    private(set) var gaveUp = false
    private var retry: Timer?
    /// How long after giving up the page is started once more, unasked.
    var retryAfter: TimeInterval = 60
    /// How many navigations were refused (tests).
    private(set) var navigationsRefused = 0
    /// Points at the top of the page that lie under the title bar (0 in full screen).
    private(set) var topInset: CGFloat = 0

    static let bookExtensions: Set<String> = ["pdf", "epub", "txt", "text", "md", "markdown"]

    /// What the rule is kept as. (Another name whenever it is changed: one made before may be used, see makeRule.)
    private static let offlineRulesName = "folio-offline-1"
    private static let offlineRules = """
    [
      {"trigger": {"url-filter": "^https?://"}, "action": {"type": "block"}},
      {"trigger": {"url-filter": "^wss?://"}, "action": {"type": "block"}}
    ]
    """

    /// Lockdown Mode (System Settings, Privacy & Security). In it WebKit gives a page no WebGL, no WebAssembly,
    /// no IndexedDB and no FileReader (measured, macOS 26): nothing Folio's page is made of, so that Folio would
    /// show an empty window. An app could take its own page out of that mode (WKWebpagePreferences, in the
    /// navigation policy; on a Mac that needs no entitlement). Folio does not: the mode is a protection the person
    /// chose, and macOS has its own list of apps the person excludes from it. Folio says why it cannot run
    /// (AppDelegate: stoppedByLockdownMode). This is what WebKit will give this app's pages: true in that mode,
    /// unless the person has excluded the app.
    static var systemLockdown: Bool { WKWebpagePreferences().isLockdownModeEnabled }

    /// Ways onto the network that the rule above does not cover, because they are not loads of an address:
    /// WebRTC (which talks to any host over UDP and TCP), WebTransport, and the looking up of and connecting to
    /// hosts a page merely mentions. The page uses none of them. WebKit has a switch for each; these are not part
    /// of its public interface, so each is thrown only where it exists (h.env.features says which were).
    private static let unwantedFeatures = ["PeerConnectionEnabled", "WebTransportEnabled", "LinkDNSPrefetchEnabled", "LinkPreconnect", "LinkPreconnectEarlyHintsEnabled"]
    /// Feature → whether it is off now.
    private(set) static var featuresOff: [String: Bool] = [:]

    private static func switchOff(_ keys: [String], in preferences: WKPreferences) {
        let list = Selector(("_features"))
        let set = Selector(("_setEnabled:forFeature:"))
        let get = Selector(("_isEnabledForFeature:"))
        let type: AnyClass = WKPreferences.self
        guard let all = class_getClassMethod(type, list), preferences.responds(to: set), preferences.responds(to: get),
              let setter = preferences.method(for: set), let getter = preferences.method(for: get) else { return }
        typealias List = @convention(c) (AnyClass, Selector) -> NSArray?
        typealias Setter = @convention(c) (AnyObject, Selector, Bool, AnyObject) -> Void
        typealias Getter = @convention(c) (AnyObject, Selector, AnyObject) -> Bool
        for feature in unsafeBitCast(method_getImplementation(all), to: List.self)(type, list) ?? [] {
            let feature = feature as AnyObject
            guard feature.responds(to: Selector(("key"))), let key = feature.value(forKey: "key") as? String, keys.contains(key) else { continue }
            unsafeBitCast(setter, to: Setter.self)(preferences, set, false, feature)
            featuresOff[key] = !unsafeBitCast(getter, to: Getter.self)(preferences, get, feature)
        }
    }

    /// How high a window's title bar is.
    static var titleBarHeight: CGFloat {
        let content = NSRect(x: 0, y: 0, width: 200, height: 200)
        return NSWindow.frameRect(forContentRect: content, styleMask: [.titled]).height - content.height
    }

    init(options: Options, outDir: URL?, lastColor: String?) {
        self.options = options
        // (this run's own folder: two Folios, each on its own library, do not share one, and what a run that was
        // killed leaves in it is removed at a later launch)
        let run = Paths.run(test: options.isTestMode)
        uploads = Uploads(dir: run.appendingPathComponent("Uploads", isDirectory: true))
        downloadsDir = run.appendingPathComponent("Downloads", isDirectory: true)
        topInset = Self.titleBarHeight
        let root = options.webRoot ?? (Bundle.main.resourceURL ?? Bundle.main.bundleURL).appendingPathComponent("web", isDirectory: true)
        scheme = SchemeHandler(root: root, uploads: uploads)
        scheme.testEndpoints = options.isTestMode
        bridge = Bridge(options: options, uploads: uploads, outDir: outDir)

        let content = WKUserContentController()
        self.content = content
        let config = WKWebViewConfiguration()
        config.websiteDataStore = Profile.dataStore(for: options.profile)
        config.setURLSchemeHandler(scheme, forURLScheme: SchemeHandler.scheme)
        config.userContentController = content
        config.applicationNameForUserAgent = "Folio/\(AppInfo.version)"
        config.mediaTypesRequiringUserActionForPlayback = .all
        config.allowsAirPlayForMediaPlayback = false
        // Tab goes to every button, not only to text fields (which is all WebKit does unless the whole Mac is set so)
        config.preferences.tabFocusesLinks = true
        Self.switchOff(Self.unwantedFeatures, in: config.preferences)
        // (a test of what Lockdown Mode does to the page: the view is made as that mode would make it, with that
        // protection switched on for this one view)
        if options.pretendLockdown != nil { config.defaultWebpagePreferences.isLockdownModeEnabled = true }
        if let limit = options.startLimit { startLimit = limit }
        // (not part of WebKit's public interface, like the two further down: asked for only where it exists)
        if options.inspect, config.preferences.responds(to: Selector(("_setDeveloperExtrasEnabled:"))) {
            config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        }

        FolioWebView.deafToRealMouse = options.stealth
        let view = FolioWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 860), configuration: config)
        view.allowsBackForwardNavigationGestures = false
        view.allowsMagnification = false
        view.allowsLinkPreview = false
        view.isInspectable = options.inspect
        // nothing is drawn behind the page until the page draws: the window's own colour shows, not a white sheet
        if view.responds(to: Selector(("_setDrawsBackground:"))) { view.setValue(false, forKey: "drawsBackground") }
        view.noMenus = options.stealth
        if options.isTestMode { Self.alwaysVisible(view) }
        view.titleStrip = topInset
        view.onWheel = { [weak view] what in
            view?.evaluateJavaScript("window.folio && window.folio.wheelBy && window.folio.wheelBy('\(what)'); void 0", completionHandler: nil)
        }
        view.onPen = { [weak view] what in
            view?.evaluateJavaScript("window.folio && window.folio.penBy && window.folio.penBy(\(what)); void 0", completionHandler: nil)
        }
        webView = view
        super.init()

        scheme.log = { [weak self] line in self?.onNote?(line) }
        bridge.host = self
        view.navigationDelegate = self
        view.uiDelegate = self
        content.addScriptMessageHandler(bridge, contentWorld: .page, name: Bridge.name)

        // what the shim is told before the page's first script runs
        var told: [String: Any] = [
            "version": AppInfo.version, "build": AppInfo.build, "test": options.isTestMode, "forwardConsole": options.forwardConsole,
            "topInset": Double(topInset),
        ]
        if let lastColor { told["lastColor"] = lastColor }
        if let profile = options.profile { told["profile"] = profile }
        let json = (try? JSONSerialization.data(withJSONObject: told)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        addScript("window.__folioNativeConfig = \(json);")
        addScript(Self.resource("shim", "js", options: options))
        // (in every frame, should a page ever have one: see unwantedFeatures; the shim does the same for the page itself)
        content.addUserScript(WKUserScript(source: "for (const n of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) { try { delete window[n]; } catch (_) {} }",
                                           injectionTime: .atDocumentStart, forMainFrameOnly: false, in: .page))
    }

    /// A test must also run while nobody is at the computer: with the screen locked or the display asleep macOS
    /// counts every window as covered, and WebKit then treats the page as hidden (no frames are drawn, timers
    /// slow to one a second). WebKit can be told not to look at whether the window is covered; this is not part
    /// of its public interface, so it is only asked for where it exists, and only in test modes.
    private(set) static var occlusionIgnored = false
    private static func alwaysVisible(_ view: WKWebView) {
        let selector = Selector(("_setWindowOcclusionDetectionEnabled:"))
        guard view.responds(to: selector), let implementation = view.method(for: selector) else { return }
        typealias Setter = @convention(c) (AnyObject, Selector, Bool) -> Void
        unsafeBitCast(implementation, to: Setter.self)(view, selector, false)
        occlusionIgnored = true
    }

    func addScript(_ source: String) {
        content.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
    }

    func addHandler(_ handler: WKScriptMessageHandlerWithReply, name: String) {
        content.addScriptMessageHandler(handler, contentWorld: .page, name: name)
    }

    /// A script that belongs to the shell. With --web-root it is read from that checkout (macos/Resources), so
    /// that an edit shows without building again; otherwise from the bundle.
    static func resource(_ name: String, _ ext: String, options: Options) -> String {
        var places: [URL] = []
        if let root = options.webRoot { places.append(root.appendingPathComponent("macos/Resources/\(name).\(ext)")) }
        if let url = Bundle.main.url(forResource: name, withExtension: ext) { places.append(url) }
        for url in places {
            if let text = try? String(contentsOf: url, encoding: .utf8) { return text }
        }
        FileHandle.standardError.write(Data("Folio: \(name).\(ext) is missing from the app bundle\n".utf8))
        exit(70)
    }

    // ------------------------------------------------------------------ start
    /// Nothing loads before the rule that keeps the page off the network is in place, and without it nothing loads
    /// at all. Should the rule's usual folder be no good (not writable, full, damaged), it is made once more in a
    /// folder that is new; should that fail too, the app says so (onCannotStart) and the page stays unloaded.
    func start() {
        offlineRuleTries = 0
        makeRule(in: Paths.caches.appendingPathComponent("ContentRuleLists", isDirectory: true), last: false)
    }

    private func makeRule(in dir: URL, last: Bool) {
        offlineRuleTries += 1
        let failed = { [weak self] (why: String) in
            guard let self else { return }
            if last {
                self.onNote?("the offline rule could not be made (\(why)): the page is not loaded")
                self.onCannotStart?(why)
            } else {
                self.onNote?("the offline rule could not be made in \(dir.path) (\(why)); once more, in a new folder")
                self.makeRule(in: Paths.run(test: self.options.isTestMode).appendingPathComponent("ContentRuleLists", isDirectory: true), last: true)
            }
        }
        Paths.ensure(dir)
        guard let store = WKContentRuleListStore(url: dir) else { return failed("no place to keep it") }
        // (a test can have the making fail: the first time, or both times)
        let broken = options.breakOfflineRule == "always" || (options.breakOfflineRule == "once" && !last)
        let inPlace = { [weak self] (list: WKContentRuleList) in
            guard let self else { return }
            self.content.add(list)
            self.offline = true
            self.load()
        }
        store.compileContentRuleList(forIdentifier: Self.offlineRulesName, encodedContentRuleList: broken ? "not a rule" : Self.offlineRules) { [weak self] list, error in
            guard let self else { return }
            if self.scheme.trace { self.onNote?("offline rule: \(list == nil ? "failed" : "in place")") }
            if let list { return inPlace(list) }
            let why = error?.localizedDescription ?? "?"
            if broken || last { return failed(why) }
            // (it is written to the disk each time it is made, and a full disk takes nothing: the one from an earlier start is the same)
            store.lookUpContentRuleList(forIdentifier: Self.offlineRulesName) { [weak self] list, _ in
                guard let list else { return failed(why) }
                self?.onNote?("the offline rule could not be made (\(why)): the one from an earlier start is used")
                inPlace(list)
            }
        }
    }

    func load() {
        // (never without the rule: whatever asks for a load, a crashed page's fresh start included)
        guard offline, let url = URL(string: SchemeHandler.start) else { return }
        isReady = false
        uploads.discardAll()
        watchStart()
        webView.load(URLRequest(url: url))
    }

    func reload() {
        guard offline else { return }
        isReady = false
        uploads.discardAll()
        watchStart()
        webView.reload()
    }

    /// A page that was loaded says when it is up (pageIsReady). One that does not, within `startLimit`, is asked
    /// what it lacks, and the app says so (onDidNotStart) instead of showing an empty window without a word.
    private func watchStart() {
        startWatch?.invalidate()
        startWatch = after(startLimit) { [weak self] in self?.didNotStart() }
    }

    /// Less room than this on the library's disk (in bytes): it is taken to be full.
    static let littleRoom: Int64 = 300_000_000

    private func didNotStart() {
        startWatch = nil
        guard !isReady, !gaveUp else { return }
        let js = "JSON.stringify({ webgl2: !!document.createElement('canvas').getContext('webgl2'), indexedDB: typeof indexedDB !== 'undefined', wasm: typeof WebAssembly !== 'undefined', folio: !!window.folio, waits: (window.folio && window.folio.waits) || '', shim: !!window.folioNative, state: document.readyState })"
        var answered = false
        let tell = { [weak self] (found: [String: Any]?) in
            guard let self, !answered else { return }
            answered = true
            guard !self.isReady, !self.gaveUp else { return }
            // (WebKit draws nothing while nobody can see the window, and the page is up with its first picture: a page
            // that only waits to be looked at is given its time again)
            if !self.options.stealth, (found?["folio"] as? Bool) == true, let window = self.window, !window.occlusionState.contains(.visible) { return self.watchStart() }
            var why = "the page does not answer"
            if let found, let waits = found["waits"] as? String, !waits.isEmpty {
                // (the page is there, says itself that the library cannot be opened, and goes on trying. On a full disk that is
                // all there is to say. With room on the disk it is something else: then the app says what can be done)
                let room = Profile.room(for: self.options.profile)
                self.onNote?("the library cannot be opened (\(waits)); room on its disk: \(room.map { "\($0 / 1_000_000) MB" } ?? "not known")")
                if let room, room < Self.littleRoom { return self.watchStart() }
                why = "the library cannot be opened (\(waits))"
            } else if let found {
                let lacks = [("webgl2", "WebGL"), ("indexedDB", "IndexedDB"), ("wasm", "WebAssembly")].filter { (found[$0.0] as? Bool) == false }.map { "no \($0.1)" }
                if !lacks.isEmpty {
                    let locked = self.options.pretendLockdown != nil || Self.systemLockdown
                    why = "WebKit gives the page \(lacks.joined(separator: ", "))\(locked ? " (Lockdown Mode is on)" : "")"
                } else if (found["folio"] as? Bool) != true {
                    why = "the page's own code did not start"
                } else {
                    why = "the page has not drawn its first picture"
                }
            }
            self.onNote?("the page did not start within \(Int(self.startLimit)) s: \(why) (--verbose prints what the page says)")
            self.onDidNotStart?(why, found ?? [:])
        }
        webView.evaluateJavaScript(js) { value, _ in
            let found = (value as? String).flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) } as? [String: Any]
            tell(found)
        }
        after(5) { tell(nil) }
    }

    /// The page writes its open pages out for a screen reader, as long as there is one (js/ui-voice.js).
    func tellVoice(_ on: Bool) {
        webView.evaluateJavaScript("window.folio && window.folio.ui && window.folio.ui.voice && window.folio.ui.voice(\(on)); void 0", completionHandler: nil)
    }

    // ------------------------------------------------------------------ BridgeHost
    func pageIsReady() {
        isReady = true
        webView.wheelIs = nil // (this page has not heard yet what moves its wheel)
        startWatch?.invalidate()
        startWatch = nil
        retry?.invalidate()
        retry = nil
        if topInset != Self.titleBarHeight { tellTopInset() }
        if !waitingFiles.isEmpty {
            let files = waitingFiles
            waitingFiles = []
            hand(files)
        }
        onReady?()
    }

    func pageColorChanged(hex: String, theme: String?, night: Bool) {
        guard let color = NSColor(hex: hex) else { return }
        onPageColor?(color, hex)
    }

    func consoleMessage(level: String, text: String) {
        print("[js] \(level): \(text)")
        onConsole?(level, text)
    }

    func openPanelHint(accept: String, multiple: Bool, directory: Bool) {
        hint = (accept, multiple, directory, Date())
    }

    /// A link out into the world, clicked by the person (the page's side sees to that: shim.js): the browser's
    /// business, or the mail program's. Nothing else is ever handed on.
    func openExternal(_ address: String) -> Bool {
        guard let url = URL(string: address), let kind = url.scheme?.lowercased(), ["http", "https", "mailto"].contains(kind) else {
            onNote?("not opened: \(address.prefix(200))")
            return false
        }
        // (a test opens nothing; the bridge has noted the address for it)
        if options.isTestMode { return true }
        return NSWorkspace.shared.open(url)
    }

    // ------------------------------------------------------------------ under the title bar
    /// The page fills the window, title bar included, so that the room's light and wall run on behind the title
    /// bar. The page keeps its own top bar clear of it: it is told how high the title bar is and uses that as the
    /// inset it already knows from tablets (css/app.css: --t). In full screen there is no title bar.
    func setTopInset(_ points: CGFloat) {
        guard points != topInset else { return }
        topInset = points
        webView.titleStrip = points
        if isReady { tellTopInset() }
    }

    private func tellTopInset() {
        webView.evaluateJavaScript("window.__folioNativeInternal && window.__folioNativeInternal.setTopInset(\(Double(topInset))); void 0", completionHandler: nil)
    }

    // ------------------------------------------------------------------ files from the Finder
    /// Files to add (opened with Folio, dropped on its Dock icon, named on the command line). They wait until the
    /// page is up, then go through the page's own import: the page fetches each one once and adds it.
    func open(_ urls: [URL]) {
        guard !urls.isEmpty else { return }
        if isReady { hand(urls) } else { waitingFiles += urls }
    }

    private func item(_ url: URL, path: String?) -> [String: Any] {
        let values = try? url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        var it: [String: Any] = [
            "token": scheme.tokens.register(url),
            "name": url.lastPathComponent,
            "type": Mime.fileType(forExtension: url.pathExtension),
            "size": values?.fileSize ?? 0,
            "lastModified": ((values?.contentModificationDate ?? Date()).timeIntervalSince1970 * 1000).rounded(),
        ]
        if let path { it["path"] = path }
        return it
    }

    /// What to tell the page about a file or a folder: a folder's books come with their path in it, and become a shelf.
    func items(for urls: [URL]) -> [[String: Any]] {
        let fm = FileManager.default
        var out: [[String: Any]] = []
        for url in urls {
            var isDir: ObjCBool = false
            guard fm.fileExists(atPath: url.path, isDirectory: &isDir) else {
                onNote?("no such file: \(url.path)")
                continue
            }
            if !isDir.boolValue {
                out.append(item(url, path: nil))
                continue
            }
            let base = url.standardizedFileURL.path
            guard let walk = fm.enumerator(at: url, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles, .skipsPackageDescendants]) else { continue }
            for case let file as URL in walk {
                guard Self.bookExtensions.contains(file.pathExtension.lowercased()), (try? file.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true else { continue }
                let rel = String(file.standardizedFileURL.path.dropFirst(base.count)).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                out.append(item(file, path: url.lastPathComponent + "/" + rel))
            }
        }
        return out
    }

    private func hand(_ urls: [URL]) {
        let list = items(for: urls)
        guard !list.isEmpty else { return }
        webView.callAsyncJavaScript("return await window.__folioNativeInternal.openFiles(items)", arguments: ["items": list], in: nil, in: .page) { [weak self] result in
            if case .failure(let error) = result { self?.onNote?("could not add the files: \(error.localizedDescription)") }
        }
    }

    // ------------------------------------------------------------------ quitting
    /// The page writes out what it still holds (its own saveNow, as on pagehide) and says when the database has it.
    /// `completion` comes after `timeout` at the latest, with whether the page said that all is saved. The limit is
    /// a timer of the run loop: it also runs out while the app is waiting to quit (see onMain).
    func flush(leaving: Bool, timeout: TimeInterval = 3.0, completion: @escaping (Bool) -> Void) {
        var done = false
        var limit: Timer?
        let finish = { (saved: Bool) in
            guard !done else { return }
            done = true
            limit?.invalidate()
            completion(saved)
        }
        limit = after(timeout) { finish(false) }
        webView.callAsyncJavaScript("return window.__folioNativeInternal ? await window.__folioNativeInternal.flush(leaving) : false", arguments: ["leaving": leaving], in: nil, in: .page) { result in
            if case .success(let value) = result, let saved = value as? Bool { finish(saved) } else { finish(false) }
        }
    }

    /// Call off every file that is on its way to its place (the person chose to quit rather than wait).
    func cancelSaves() {
        bridge.saves.cancelAll()
        for entry in downloads.values { entry.download.cancel { _ in } }
    }

    // ------------------------------------------------------------------ WKNavigationDelegate
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(policy(for: navigationAction))
    }

    private func policy(for navigationAction: WKNavigationAction) -> WKNavigationActionPolicy {
        if navigationAction.shouldPerformDownload { return .download }
        guard let url = navigationAction.request.url, let kind = url.scheme?.lowercased() else { return .cancel }
        let inMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
        if SchemeHandler.isOurs(url), !url.path.hasPrefix("/__native/") { return .allow }
        if !inMainFrame, ["about", "blob", "data"].contains(kind) { return .allow }
        // Anything else goes nowhere. A link out into the world that a person clicks never gets this far: the
        // page's side takes the click and asks for the browser (shim.js; openExternal above). What does arrive
        // here was begun by script, and WebKit calls a script's a.click() a clicked link too.
        navigationsRefused += 1
        onNote?("navigation refused: \(url.absoluteString.prefix(200))")
        return .cancel
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if scheme.trace { onNote?("loading \(webView.url?.absoluteString ?? "?")") }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if scheme.trace {
            onNote?("loaded \(webView.url?.absoluteString ?? "?")")
            traceState(8)
        }
    }

    /// FOLIO_TRACE: how the page is doing, every second for a while after a load.
    private func traceState(_ times: Int) {
        guard times > 0, !isReady else { return }
        let js = "JSON.stringify({hidden: document.hidden, vis: document.visibilityState, focus: document.hasFocus(), folio: !!window.folio, shelf: !!(window.folio && folio.shelf), reader: !!(window.folio && folio.reader), lastRenderT: window.folio ? (folio.lastRenderT || 0) : null, native: !!window.folioNative, ready: document.readyState, fonts: document.fonts ? document.fonts.status : null})"
        webView.evaluateJavaScript(js) { [weak self] value, error in
            self?.onNote?("state: \(value ?? error?.localizedDescription ?? "?") windowVisible=\(self?.window?.isVisible ?? false) occlusionVisible=\(self?.window?.occlusionState.contains(.visible) ?? false)")
            after(1) { self?.traceState(times - 1) }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        onNote?("the page did not load: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        onNote?("the page stopped loading: \(error.localizedDescription)")
    }

    /// The page's process died: start it again, unless it keeps dying. Then the app says so and offers to try
    /// again (onGaveUp), and tries once more by itself when a minute has passed.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        let now = Date()
        crashes = crashes.filter { now.timeIntervalSince($0) < 60 } + [now]
        onNote?("the page's process ended unexpectedly (\(crashes.count) in the last minute)")
        isReady = false
        startWatch?.invalidate()
        startWatch = nil
        retry?.invalidate()
        retry = nil
        if crashes.count <= 3 { return load() }
        gaveUp = true
        onNote?("the page keeps stopping: not started again for now")
        retry = after(retryAfter) { [weak self] in self?.tryAgain() }
        onGaveUp?()
    }

    /// Start the page once more after giving up.
    func tryAgain() {
        retry?.invalidate()
        retry = nil
        guard !isReady else { return }
        crashes = []
        gaveUp = false
        load()
    }

    // ------------------------------------------------------------------ WKUIDelegate
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // (no second window, and nothing handed to the browser from here: see decidePolicyFor)
        navigationsRefused += 1
        onNote?("window refused: \((navigationAction.request.url?.absoluteString ?? "").prefix(200))")
        return nil
    }

    /// <input type=file>: the page's "Add books" and "Add a folder".
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        choosersAsked += 1
        if options.isTestMode {
            // (never a panel in a test: what the script queued, or nothing, as if cancelled)
            return completionHandler(queuedChoices.isEmpty ? nil : queuedChoices.removeFirst())
        }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = !parameters.allowsDirectories
        panel.resolvesAliases = true
        panel.prompt = "Add"
        if !parameters.allowsDirectories, let hint, Date().timeIntervalSince(hint.at) < 3 {
            let types = Self.types(accepting: hint.accept)
            if !types.isEmpty { panel.allowedContentTypes = types }
        }
        hint = nil
        let done: (NSApplication.ModalResponse) -> Void = { response in completionHandler(response == .OK ? panel.urls : nil) }
        show(panel, on: window, done)
    }

    /// An input's accept attribute (".pdf,application/pdf,…") as file types.
    static func types(accepting accept: String) -> [UTType] {
        var out: [UTType] = []
        for raw in accept.split(separator: ",") {
            let token = raw.trimmingCharacters(in: .whitespaces).lowercased()
            let type = token.hasPrefix(".") ? UTType(filenameExtension: String(token.dropFirst())) : UTType(mimeType: token)
            if let type, !out.contains(type) { out.append(type) }
        }
        return out
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard !options.isTestMode, let window else {
            onNote?("alert: \(message)")
            return completionHandler()
        }
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard !options.isTestMode, let window else {
            onNote?("confirm (answered yes): \(message)")
            return completionHandler(true)
        }
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    /// prompt(): a question with a line to type the answer on. (In a test: answered with what it suggests.)
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard !options.isTestMode, let window else {
            onNote?("prompt (answered with what it suggests): \(prompt)")
            return completionHandler(defaultText ?? "")
        }
        let alert = NSAlert()
        alert.messageText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24))
        field.stringValue = defaultText ?? ""
        alert.accessoryView = field
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil) }
    }

    // ------------------------------------------------------------------ WKDownloadDelegate
    // A page hands a file over by clicking an <a download> on a blob: URL. That becomes a download: where to is
    // asked in a save panel, the bytes go from WebKit straight to a file in this run's folder, and only a whole
    // file is moved to the place chosen. (The page's own "save this file", js/main.js: giveFile, is led through
    // folioNative.saveFile instead, which can tell the page how it went: shim.js. This is for whatever else
    // clicks such a link.)
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let name = Bridge.safeFileName(suggestedFilename, fallback: "Study Shelf file")
        // (under a short name of its own: the suggested one may be as long as a name can be)
        let temp = downloadsDir.appendingPathComponent(UUID().uuidString + ".download")
        let begin = { (dest: URL) in
            do {
                try FileManager.default.createDirectory(at: self.downloadsDir, withIntermediateDirectories: true)
                self.downloads[ObjectIdentifier(download)] = (download, temp, dest, self.bridge.saves.begin(dest))
                completionHandler(temp)
            } catch {
                self.onNote?("could not save \(name): \(error.localizedDescription)")
                completionHandler(nil)
            }
        }
        switch bridge.testChoice(for: name) {
        case .to(let dest): begin(dest)
        case .cancelled: completionHandler(nil)
        case .ask: bridge.askWhere(name: name) { dest in if let dest { begin(dest) } else { completionHandler(nil) } }
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let entry = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let saves = bridge.saves
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result { try Bridge.install(entry.temp, at: entry.dest, ticket: entry.ticket, saves: saves) }
            try? FileManager.default.removeItem(at: entry.temp)
            onMain {
                switch result {
                case .success: self.bridge.noteSaved(entry.dest)
                case .failure(let error): if !(error is SaveCancelled) { self.saveFailed(entry.dest, error) }
                }
                saves.end(entry.ticket)
            }
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard let entry = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        try? FileManager.default.removeItem(at: entry.temp)
        bridge.saves.end(entry.ticket)
        if (error as NSError).code == NSURLErrorCancelled { return }
        saveFailed(entry.dest, error)
    }

    private func saveFailed(_ dest: URL, _ error: Error) {
        onNote?("could not save \(dest.lastPathComponent): \(error.localizedDescription)")
        guard !options.isTestMode, let window else { return }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "“\(dest.lastPathComponent)” could not be saved."
        alert.informativeText = error.localizedDescription
        alert.beginSheetModal(for: window)
    }
}

extension NSColor {
    /// "#rrggbb"
    convenience init?(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
        self.init(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }

    var hexString: String {
        guard let c = usingColorSpace(.sRGB) else { return "" }
        return String(format: "#%02x%02x%02x", Int((c.redComponent * 255).rounded()), Int((c.greenComponent * 255).rounded()), Int((c.blueComponent * 255).rounded()))
    }

    /// How light it is (0 … 1), as the eye has it.
    var luminance: CGFloat {
        guard let c = usingColorSpace(.sRGB) else { return 1 }
        return 0.2126 * c.redComponent + 0.7152 * c.greenComponent + 0.0722 * c.blueComponent
    }
}

/// AppKit shows no second panel on a window that has a sheet already: it beeps, and never answers. So the panel waits for its turn.
func show(_ panel: NSSavePanel, on window: NSWindow?, _ done: @escaping (NSApplication.ModalResponse) -> Void) {
    guard let window, window.isVisible else { return panel.begin(completionHandler: done) }
    guard window.attachedSheet != nil else { return panel.beginSheetModal(for: window, completionHandler: done) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { show(panel, on: window, done) }
}
