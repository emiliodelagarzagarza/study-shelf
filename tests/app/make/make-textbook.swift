// A made-up textbook of the size of a real one: swift make-textbook.swift OUT.pdf
// 640 pages, 16 chapters in 3 levels (a front matter, exercises, an index), page labels i-xvi and 1-624, 7 x 10 inches.
import AppKit
import PDFKit

let out = URL(fileURLWithPath: CommandLine.arguments[1])
var box = CGRect(x: 0, y: 0, width: 504, height: 720)
let chapters = ["Vectors and the Geometry of Space", "Vector-Valued Functions", "Partial Derivatives", "Multiple Integrals", "Line Integrals", "Green's Theorem", "Surface Integrals", "The Divergence Theorem", "Stokes' Theorem", "Differential Forms", "Curvilinear Coordinates", "Extrema and Lagrange Multipliers", "Taylor's Theorem in Several Variables", "The Implicit Function Theorem", "Fourier Series and Heat Flow", "Potential Theory"]
let kinds = ["Definitions and First Examples", "Limits and Continuity", "The Chain Rule Revisited", "Worked Problems", "Applications to Mechanics", "A Proof of the Main Theorem"]
let words = "the of a function vector field surface curve gradient point region integral that is with respect to along each and we let be continuous on open set partial derivative exists limit then theorem follows from by direct computation where boundary orientation normal unit density mass force work done path closed smooth piecewise".split(separator: " ").map(String.init)
var seed: UInt64 = 88172645463325252
func rnd(_ n: Int) -> Int { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; return Int(seed % UInt64(n)) }
func sentence() -> String { var s = (0..<(8 + rnd(12))).map { _ in words[rnd(words.count)] }.joined(separator: " "); s = s.prefix(1).uppercased() + s.dropFirst(); return s + "." }
let body = NSFont(name: "Times New Roman", size: 10.5)!, head = NSFont(name: "Times New Roman Bold", size: 20)!, sub = NSFont(name: "Times New Roman Bold", size: 13)!, small = NSFont(name: "Times New Roman", size: 9)!
let para = NSMutableParagraphStyle(); para.alignment = .justified; para.lineSpacing = 1.5; para.paragraphSpacing = 6; para.firstLineHeadIndent = 12

struct Entry { let title: String; let page: Int; let depth: Int }
var entries: [Entry] = [], pages: [(title: String?, size: NSFont, run: String)] = []
func page(_ title: String?, _ size: NSFont, _ run: String) { pages.append((title, size, run)) }
page("A Course in Vector Calculus", head, ""); page(nil, body, "")
entries.append(Entry(title: "Contents", page: pages.count, depth: 0)); for _ in 0..<6 { page("Contents", sub, "Contents") }
entries.append(Entry(title: "Preface", page: pages.count, depth: 0)); for i in 0..<8 { page(i == 0 ? "Preface" : nil, head, "Preface") }
let front = pages.count
for (c, name) in chapters.enumerated() {
    let title = "\(c + 1)  \(name)"
    entries.append(Entry(title: title, page: pages.count, depth: 0))
    for (k, kind) in kinds.enumerated() {
        entries.append(Entry(title: "\(c + 1).\(k + 1)  \(kind)", page: pages.count, depth: 1))
        let long = 4 + rnd(4)
        for i in 0..<long {
            if i == 1 { entries.append(Entry(title: "Remarks on Notation", page: pages.count, depth: 2)) }
            if i == 3 { entries.append(Entry(title: "Further Examples", page: pages.count, depth: 2)) }
            page(i == 0 ? (k == 0 ? "Chapter \(c + 1)\n\(name)" : "\(c + 1).\(k + 1)  \(kind)") : nil, i == 0 && k == 0 ? head : sub, name)
        }
    }
    entries.append(Entry(title: "Exercises for Chapter \(c + 1)", page: pages.count, depth: 1)); page("Exercises", sub, name); page(nil, body, name)
}
entries.append(Entry(title: "Answers to Odd-Numbered Exercises", page: pages.count, depth: 0)); while pages.count < 628 { page(pages.count == entries.last!.page ? "Answers to Odd-Numbered Exercises" : nil, sub, "Answers") }
entries.append(Entry(title: "Index", page: pages.count, depth: 0)); while pages.count < 640 { page(nil, body, "Index") }

let data = NSMutableData()
let ctx = CGContext(consumer: CGDataConsumer(data: data)!, mediaBox: &box, [kCGPDFContextTitle: "A Course in Vector Calculus", kCGPDFContextAuthor: "E. Marrow and J. Tindall"] as CFDictionary)!
for (n, p) in pages.enumerated() {
    ctx.beginPDFPage(nil)
    NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
    let label = n < front ? ["i","ii","iii","iv","v","vi","vii","viii","ix","x","xi","xii","xiii","xiv","xv","xvi"][min(n, 15)] : "\(n - front + 1)"
    if n > 1 { ("\(label)    \(p.run)" as NSString).draw(at: NSPoint(x: 54, y: 684), withAttributes: [.font: small]) }
    var top = 664.0
    if let t = p.title { let h = (t as NSString).boundingRect(with: NSSize(width: 396, height: 200), options: .usesLineFragmentOrigin, attributes: [.font: p.size]).height; (t as NSString).draw(with: NSRect(x: 54, y: top - h, width: 396, height: h), options: .usesLineFragmentOrigin, attributes: [.font: p.size]); top -= h + 14 }
    if n > 1 {
        let text = (0..<7).map { _ in (0..<(3 + rnd(3))).map { _ in sentence() }.joined(separator: " ") }.joined(separator: "\n") + "\npagemark\(n + 1)"
        (text as NSString).draw(with: NSRect(x: 54, y: 48, width: 396, height: top - 48), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: [.font: body, .paragraphStyle: para])
    }
    NSGraphicsContext.restoreGraphicsState(); ctx.endPDFPage()
}
ctx.closePDF()
let pdf = PDFDocument(data: data as Data)!
let root = PDFOutline(); var last: [Int: PDFOutline] = [-1: root]
for e in entries { let o = PDFOutline(); o.label = e.title; o.destination = PDFDestination(page: pdf.page(at: e.page)!, at: NSPoint(x: 0, y: 720)); let up = last[e.depth - 1]!; up.insertChild(o, at: up.numberOfChildren); last[e.depth] = o }
pdf.outlineRoot = root
pdf.write(to: out)
print("\(pages.count) pages, \(entries.count) outline entries, first chapter on page \(front + 1)")
