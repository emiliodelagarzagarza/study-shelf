// The other files a student has: swift make-student-set.swift OUTDIR
//   slides.pdf   16:9 lecture slides, 45 pages, no outline      pset.pdf    a problem set, 5 letter pages, no outline
//   scan.pdf     12 pages that are pictures, no text at all     locked.pdf  9 pages, locked against copying (opens without a password)
import AppKit
import PDFKit
let dir = URL(fileURLWithPath: CommandLine.arguments[1])
func font(_ n: String, _ s: CGFloat) -> NSFont { NSFont(name: n, size: s) ?? .systemFont(ofSize: s) }
func draw(_ t: String, _ r: NSRect, _ f: NSFont, _ c: NSColor = .black) { (t as NSString).draw(with: r, options: [.usesLineFragmentOrigin], attributes: [.font: f, .foregroundColor: c]) }
func pdf(_ size: CGSize, _ n: Int, title: String?, _ page: (Int) -> Void) -> Data {
    let data = NSMutableData(); var box = CGRect(origin: .zero, size: size)
    let ctx = CGContext(consumer: CGDataConsumer(data: data)!, mediaBox: &box, title.map { [kCGPDFContextTitle: $0] as CFDictionary })!
    for i in 1...n { ctx.beginPDFPage(nil); NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false); page(i); NSGraphicsContext.restoreGraphicsState(); ctx.endPDFPage() }
    ctx.closePDF(); return data as Data
}
let topics = ["What a tide is", "The moon pulls", "The far side", "Two tides a day", "Spring tides", "Neap tides", "The shape of a bay", "Reading a tide table", "Currents"]
try! pdf(CGSize(width: 960, height: 540), 45, title: "A Talk about Tides") { i in
    NSColor(calibratedRed: 0.13, green: 0.2, blue: 0.42, alpha: 1).setFill(); NSRect(x: 0, y: 470, width: 960, height: 70).fill()
    draw(i == 1 ? "A Talk about Tides" : topics[(i - 2) % topics.count], NSRect(x: 40, y: 480, width: 880, height: 44), font("Helvetica-Bold", 32), .white)
    draw("Water stands higher here than an hour ago.\n\nThis slide is filler for a test. It has a few lines of plain words, long enough to wrap once or twice in the box they stand in.\n\nIn six hours it will be low again.\n\nslidemark\(String(format: "%03d", i))", NSRect(x: 60, y: 70, width: 560, height: 370), font("Helvetica", 22))
    NSColor.systemOrange.setFill(); for k in 0..<9 { NSRect(x: 660 + Double(k) * 28, y: 120, width: 22, height: 30 + Double((k * 37 + i * 11) % 200)).fill() }
    draw("\(i)", NSRect(x: 900, y: 14, width: 50, height: 24), font("Helvetica", 14), .gray)
}.write(to: dir.appendingPathComponent("slides.pdf"))
try! pdf(CGSize(width: 612, height: 792), 5, title: nil) { i in
    draw("Problem Set 3", NSRect(x: 72, y: 700, width: 468, height: 30), font("Times-Bold", 20))
    for k in 0..<4 { draw("\((i - 1) * 4 + k + 1). Let F(x, y, z) = (yz, xz, xy). Show that F is conservative, find a potential for it, and compute the line integral of F along the curve r(t) = (cos t, sin t, t) from t = 0 to t = pi/2. psetmark\(String(format: "%03d", (i - 1) * 4 + k + 1))", NSRect(x: 72, y: 560 - Double(k) * 140, width: 468, height: 120), font("Times-Roman", 12)) }
}.write(to: dir.appendingPathComponent("pset.pdf"))
try! pdf(CGSize(width: 468, height: 684), 12, title: "Scanned Chapter") { i in
    let w = 975, h = 1425
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSColor(calibratedRed: 0.95, green: 0.92, blue: 0.84, alpha: 1).setFill(); NSRect(x: 0, y: 0, width: w, height: h).fill()
    draw("Page \(i) of a scan. A body moves with constant velocity unless a force acts on it. The rate of change of momentum equals the applied force. ".appending(String(repeating: "To every action there is an equal and opposite reaction. ", count: 12)), NSRect(x: 100, y: 120, width: 775, height: 1180), font("Times-Roman", 30))
    NSGraphicsContext.restoreGraphicsState()
    let jpg = NSBitmapImageRep(data: rep.representation(using: .jpeg, properties: [.compressionFactor: 0.7])!)!
    NSImage(cgImage: jpg.cgImage!, size: NSSize(width: 468, height: 684)).draw(in: NSRect(x: 0, y: 0, width: 468, height: 684))
}.write(to: dir.appendingPathComponent("scan.pdf"))
let plain = PDFDocument(data: pdf(CGSize(width: 432, height: 648), 9, title: "Locked Handout") { i in draw("This handout is locked against copying.\n\nlockmark\(String(format: "%03d", i))", NSRect(x: 54, y: 400, width: 324, height: 180), font("Times-Roman", 14)) })!
let root = PDFOutline(); for (k, p) in [0, 3, 6].enumerated() { let o = PDFOutline(); o.label = "Part \(k + 1)"; o.destination = PDFDestination(page: plain.page(at: p)!, at: NSPoint(x: 0, y: 648)); root.insertChild(o, at: k) }; plain.outlineRoot = root
print("locked:", plain.write(to: dir.appendingPathComponent("locked.pdf"), withOptions: [.ownerPasswordOption: "fixture-owner"]))
print("sealed:", plain.write(to: dir.appendingPathComponent("sealed.pdf"), withOptions: [.userPasswordOption: "fixture-user", .ownerPasswordOption: "fixture-owner"]))
