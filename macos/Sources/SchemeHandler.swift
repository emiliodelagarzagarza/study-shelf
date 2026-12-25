// Folio for macOS: folio://app/… : the web app's own files, and a few reserved paths under /__native/ through
// which bytes pass between the page and the app.
//
//   GET  folio://app/                        index.html
//   GET  folio://app/js/main.js …            files of the web app (only its own top-level folders)
//   GET  folio://app/again-1/js/main.js …    the same files (js/hire.js asks this way for one that was cut off)
//   POST folio://app/__native/upload/<id>    a piece of a file on its way from the page (Bridge.swift: saveFile …)
//   GET  folio://app/__native/open/<token>   a file handed to the page, once (opened from the Finder; fixtures)
//   POST folio://app/__native/echo           test modes only: what arrived, as { length, sha256, via }
//
// WebKit calls start and stop on the main thread and must be answered there, and never after stop: every answer
// first looks the task up in `live`.

import Foundation
import CryptoKit
import WebKit

enum Mime {
    static let table: [String: String] = [
        "html": "text/html; charset=utf-8",
        "htm": "text/html; charset=utf-8",
        "css": "text/css; charset=utf-8",
        // (modules and module workers are refused unless they come as JavaScript)
        "js": "text/javascript; charset=utf-8",
        "mjs": "text/javascript; charset=utf-8",
        "json": "application/json; charset=utf-8",
        "map": "application/json; charset=utf-8",
        "webmanifest": "application/manifest+json; charset=utf-8",
        "txt": "text/plain; charset=utf-8",
        "md": "text/markdown; charset=utf-8",
        "xml": "application/xml; charset=utf-8",
        "svg": "image/svg+xml",
        "png": "image/png",
        "webp": "image/webp",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "gif": "image/gif",
        "avif": "image/avif",
        "ico": "image/x-icon",
        "woff2": "font/woff2",
        "woff": "font/woff",
        "ttf": "font/ttf",
        "otf": "font/otf",
        "pfb": "application/x-font-type1",
        "bin": "application/octet-stream",
        "bcmap": "application/octet-stream",
        "wasm": "application/wasm",
        "pdf": "application/pdf",
        "epub": "application/epub+zip",
        "zip": "application/zip",
    ]

    static func type(forExtension ext: String) -> String {
        if let t = table[ext.lowercased()] { return t }
        return ext.isEmpty ? "text/plain; charset=utf-8" : "application/octet-stream" // (LICENSE and the like)
    }

    /// For a File made in the page: what the page's own import goes by.
    static func fileType(forExtension ext: String) -> String {
        switch ext.lowercased() {
        case "pdf": return "application/pdf"
        case "epub": return "application/epub+zip"
        case "txt", "text": return "text/plain"
        case "md", "markdown": return "text/markdown"
        case "zip": return "application/zip"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        default: return ""
        }
    }
}

/// Files handed to the page: each can be fetched once from /__native/open/<token>. Main thread.
final class FileTokens {
    private var files: [String: URL] = [:]

    func register(_ url: URL) -> String {
        let token = UUID().uuidString.lowercased()
        files[token] = url
        return token
    }

    func take(_ token: String) -> URL? { files.removeValue(forKey: token) }
}

/// Files on their way from the page, written piece by piece. Any thread.
final class Uploads {
    let dir: URL
    /// A file the page stopped sending and never said so: after this long without a piece it is dropped.
    static let idleLimit: TimeInterval = 600
    private let queue = DispatchQueue(label: "local.folio.uploads")
    private var open: [String: (url: URL, handle: FileHandle, size: Int64, touched: Date)] = [:]

    init(dir: URL) {
        self.dir = dir
    }

    static func isValidID(_ id: String) -> Bool {
        let ok = CharacterSet(charactersIn: "abcdefABCDEF0123456789-")
        return id.count >= 8 && id.count <= 64 && id.unicodeScalars.allSatisfy { ok.contains($0) }
    }

    /// → how many bytes there are of it now.
    func append(id: String, data: Data) throws -> Int64 {
        try queue.sync {
            if open[id] == nil {
                dropIdle()
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                let url = dir.appendingPathComponent(id + ".part")
                guard FileManager.default.createFile(atPath: url.path, contents: nil) else {
                    throw CocoaError(.fileWriteUnknown, userInfo: [NSFilePathErrorKey: url.path])
                }
                open[id] = (url, try FileHandle(forWritingTo: url), 0, Date())
            }
            guard var entry = open[id] else { throw CocoaError(.fileWriteUnknown) }
            try entry.handle.write(contentsOf: data)
            entry.size += Int64(data.count)
            entry.touched = Date()
            open[id] = entry
            return entry.size
        }
    }

    /// (on the queue) What has had no piece for a long while is not coming any more.
    private func dropIdle(olderThan limit: TimeInterval = Uploads.idleLimit) {
        let now = Date()
        for (id, entry) in open where now.timeIntervalSince(entry.touched) > limit {
            try? entry.handle.close()
            try? FileManager.default.removeItem(at: entry.url)
            open[id] = nil
        }
    }

    /// The finished file: from now on it is the caller's to move or delete.
    func take(id: String) -> (url: URL, size: Int64)? {
        queue.sync {
            guard let entry = open.removeValue(forKey: id) else { return nil }
            try? entry.handle.close()
            return (entry.url, entry.size)
        }
    }

    func discard(id: String) {
        if let gone = take(id: id) { try? FileManager.default.removeItem(at: gone.url) }
    }

    /// The page that was sending them is gone (it was loaded anew, or its process ended): so are they.
    /// With a limit: only those that have had no piece for that long.
    func discardAll(idleFor limit: TimeInterval = 0) {
        queue.sync { dropIdle(olderThan: limit <= 0 ? -1 : limit) }
    }

    /// How many are on their way (tests).
    var count: Int { queue.sync { open.count } }

    func removeAll() {
        queue.sync {
            for entry in open.values { try? entry.handle.close() }
            open.removeAll()
        }
        try? FileManager.default.removeItem(at: dir)
    }
}

final class SchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "folio"
    static let host = "app"
    static let origin = "folio://app"
    static let start = "folio://app/index.html"
    /// What of a checkout is the web app: nothing else in the folder is served (no .git, no macos/, no sw.js).
    static let topLevel: Set<String> = ["index.html", "manifest.webmanifest", "css", "js", "fonts", "icons", "assets", "vendor"]
    private static let piece = 2 << 20

    let root: URL
    private let rootPrefix: String
    let tokens = FileTokens()
    let uploads: Uploads
    var testEndpoints = false
    /// FOLIO_TRACE=1 in the environment: every request is noted.
    var trace = ProcessInfo.processInfo.environment["FOLIO_TRACE"] == "1"
    var log: (String) -> Void = { _ in }

    private var live: [ObjectIdentifier: WKURLSchemeTask] = [:]
    /// Which upload a request that is still being answered belongs to: should WebKit stop the request (the page
    /// went away in the middle), the upload goes with it.
    private var uploading: [ObjectIdentifier: String] = [:]
    /// How many requests were turned away because their address was not exactly folio://app (tests).
    private(set) var refused = 0
    private let io = DispatchQueue(label: "local.folio.scheme", qos: .userInitiated, attributes: .concurrent)

    init(root: URL, uploads: Uploads) {
        let resolved = root.resolvingSymlinksInPath().standardizedFileURL
        self.root = resolved
        self.rootPrefix = resolved.path.hasSuffix("/") ? resolved.path : resolved.path + "/"
        self.uploads = uploads
    }

    // ------------------------------------------------------------------ WKURLSchemeHandler
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        live[ObjectIdentifier(task)] = task
        let request = task.request
        // Exactly folio://app and nothing else: with a port or a user name in it (folio://app:99, folio://me@app) an
        // address is another origin to WebKit, and a page there would have a library of its own, an empty one.
        guard let url = request.url, Self.isOurs(url) else {
            refused += 1
            return answer(task, status: 404, text: "Not found")
        }
        guard let encoded = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath,
              let path = encoded.removingPercentEncoding
        else { return answer(task, status: 404, text: "Not found") }
        let method = (request.httpMethod ?? "GET").uppercased()
        if trace { log("\(method) \(path)") }
        if path.hasPrefix("/__native/") { return native(task, method: method, path: path) }
        guard method == "GET" || method == "HEAD" else { return answer(task, status: 405, text: "Method not allowed") }
        guard let file = resolve(Self.plain(path)) else {
            if path != "/sw.js" { log("404 \(path)") }
            return answer(task, status: 404, text: "Not found")
        }
        send(task, file: file, contentType: Mime.type(forExtension: file.pathExtension), headOnly: method == "HEAD")
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        live[id] = nil
        if let upload = uploading.removeValue(forKey: id) { uploads.discard(id: upload) }
    }

    /// folio://app/… and nothing more to the address than that.
    static func isOurs(_ url: URL) -> Bool {
        url.scheme?.lowercased() == scheme && url.host == host && url.port == nil && url.user == nil && url.password == nil
    }

    // ------------------------------------------------------------------ the web app's files
    /// /again-1/js/… is /js/… (scripts and what they read, nothing else). When WebKit's networking process ends, WebKit
    /// stops every request that is under way and does not tell the page; and it lets later ones for the same address
    /// wait for that one, without asking here.
    static func plain(_ path: String) -> String {
        guard let again = path.range(of: "^/again-[0-9]{1,6}(?=/(js|vendor|assets)/)", options: .regularExpression) else { return path }
        return String(path[again.upperBound...])
    }

    /// The file a path stands for, or nil: outside the web app, hidden, a folder, or not there. `path` has had its
    /// %XX undone, so "..%2f" arrives here as "../" and is refused like any other way up.
    func resolve(_ path: String) -> URL? {
        var rel = path
        if rel.isEmpty || rel == "/" { rel = "/index.html" }
        guard rel.hasPrefix("/"), !rel.contains("\0"), !rel.contains("\\") else { return nil }
        let parts = rel.split(separator: "/", omittingEmptySubsequences: false).dropFirst().map(String.init)
        guard let first = parts.first, Self.topLevel.contains(first) else { return nil }
        var url = root
        for part in parts {
            if part.isEmpty || part.hasPrefix(".") { return nil } // (also "." and "..")
            url.appendPathComponent(part)
        }
        // … and wherever links on disk may lead, it has to end up inside the web app's folder
        let real = url.resolvingSymlinksInPath().standardizedFileURL
        guard real.path.hasPrefix(rootPrefix) else { return nil }
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: real.path, isDirectory: &isDir), !isDir.boolValue else { return nil }
        return real
    }

    /// A file from disk, read away from the main thread and passed on in pieces.
    private func send(_ task: WKURLSchemeTask, file: URL, contentType: String, headOnly: Bool = false) {
        let id = ObjectIdentifier(task)
        io.async { [weak self] in
            guard let self else { return }
            let handle: FileHandle
            let size: UInt64
            do {
                handle = try FileHandle(forReadingFrom: file)
                size = try handle.seekToEnd()
                try handle.seek(toOffset: 0)
            } catch {
                DispatchQueue.main.async { self.answer(task, status: 404, text: "Not found") }
                return
            }
            DispatchQueue.main.async {
                guard self.live[id] != nil, let url = task.request.url,
                      let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: self.headers(contentType, length: Int(size)))
                else {
                    try? handle.close()
                    return
                }
                task.didReceive(response)
                if headOnly || size == 0 {
                    task.didFinish()
                    self.live[id] = nil
                    try? handle.close()
                } else {
                    self.pump(task, id: id, handle: handle, left: size)
                }
            }
        }
    }

    private func pump(_ task: WKURLSchemeTask, id: ObjectIdentifier, handle: FileHandle, left: UInt64) {
        io.async { [weak self] in
            guard let self else { return }
            let want = Int(min(left, UInt64(Self.piece)))
            let data = try? handle.read(upToCount: want)
            DispatchQueue.main.async {
                guard self.live[id] != nil else {
                    try? handle.close()
                    return
                }
                guard let data, !data.isEmpty else {
                    // (shorter than it was a moment ago)
                    task.didFailWithError(URLError(.cannotLoadFromNetwork))
                    self.live[id] = nil
                    try? handle.close()
                    return
                }
                task.didReceive(data)
                let rest = left - UInt64(data.count)
                if rest == 0 {
                    task.didFinish()
                    self.live[id] = nil
                    try? handle.close()
                } else {
                    self.pump(task, id: id, handle: handle, left: rest)
                }
            }
        }
    }

    private func headers(_ contentType: String, length: Int) -> [String: String] {
        // no-cache: an edited file shows after a reload
        ["Content-Type": contentType, "Content-Length": String(length), "Cache-Control": "no-cache"]
    }

    /// A short answer. Main thread.
    private func answer(_ task: WKURLSchemeTask, status: Int, contentType: String = "text/plain; charset=utf-8", body: Data) {
        let id = ObjectIdentifier(task)
        guard live[id] != nil else { return }
        defer { live[id] = nil }
        guard let url = task.request.url,
              let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers(contentType, length: body.count))
        else {
            task.didFailWithError(URLError(.badServerResponse))
            return
        }
        task.didReceive(response)
        if !body.isEmpty, (task.request.httpMethod ?? "GET").uppercased() != "HEAD" { task.didReceive(body) }
        task.didFinish()
    }

    private func answer(_ task: WKURLSchemeTask, status: Int, text: String) {
        answer(task, status: status, body: Data(text.utf8))
    }

    private func answer(_ task: WKURLSchemeTask, status: Int = 200, json: [String: Any]) {
        let body = (try? JSONSerialization.data(withJSONObject: json)) ?? Data("{}".utf8)
        answer(task, status: status, contentType: "application/json; charset=utf-8", body: body)
    }

    // ------------------------------------------------------------------ /__native/
    private func native(_ task: WKURLSchemeTask, method: String, path: String) {
        let parts = path.split(separator: "/").map(String.init) // ["__native", what, …]
        guard parts.count >= 2 else { return answer(task, status: 404, text: "Not found") }
        switch (parts[1], method, parts.count) {
        case ("open", "GET", 3):
            guard let file = tokens.take(parts[2]) else { return answer(task, status: 404, text: "Not found") }
            send(task, file: file, contentType: Mime.type(forExtension: file.pathExtension))

        case ("upload", "POST", 3):
            let id = parts[2]
            guard Uploads.isValidID(id) else { return answer(task, status: 400, text: "Bad upload id") }
            let key = ObjectIdentifier(task)
            uploading[key] = id
            body(of: task.request) { [weak self] data, via in
                guard let self else { return }
                let result = Result { try self.uploads.append(id: id, data: data ?? Data()) }
                DispatchQueue.main.async {
                    // (stopped while the piece was being written: the upload went with the request, and what the
                    // writing has just made of it anew goes too)
                    guard self.uploading.removeValue(forKey: key) != nil else { return self.uploads.discard(id: id) }
                    switch result {
                    case .success(let total): self.answer(task, json: ["ok": true, "received": data?.count ?? 0, "total": total, "via": via])
                    case .failure(let error): self.answer(task, status: 500, json: ["ok": false, "error": error.localizedDescription])
                    }
                }
            }

        case ("echo", "POST", 2) where testEndpoints:
            body(of: task.request) { [weak self] data, via in
                guard let self else { return }
                let digest = data.map { SHA256.hash(data: $0).map { String(format: "%02x", $0) }.joined() } ?? ""
                DispatchQueue.main.async {
                    self.answer(task, json: ["length": data?.count ?? -1, "sha256": digest, "via": via])
                }
            }

        default:
            answer(task, status: 404, text: "Not found")
        }
    }

    /// What a request carries, read away from the main thread. `via`: how WebKit handed it over.
    private func body(of request: URLRequest, then: @escaping (Data?, String) -> Void) {
        if let data = request.httpBody {
            io.async { then(data, "httpBody") }
        } else if let stream = request.httpBodyStream {
            let carried = Carried(stream)
            io.async { then(Self.readAll(carried.value), "httpBodyStream") }
        } else {
            io.async { then(nil, "none") }
        }
    }

    private static func readAll(_ stream: InputStream) -> Data {
        var data = Data()
        let size = 1 << 20
        let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: size)
        defer { buffer.deallocate() }
        stream.open()
        defer { stream.close() }
        while true {
            let n = stream.read(buffer, maxLength: size)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return data
    }
}

/// Something handed from one thread to exactly one other, which from then on is its only user.
struct Carried<T>: @unchecked Sendable {
    let value: T
    init(_ value: T) { self.value = value }
}
