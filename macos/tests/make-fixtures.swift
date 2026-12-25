// Folio for macOS: makes the files the tests read (macos/tests/fixtures/). Only Apple's frameworks; the files come
// out the same every time, so tests can count on what is in them.
//
//   make-fixtures <folder>        (build.sh compiles and runs this when the fixtures are missing)
//
//   fixture-outline.pdf   40 pages of real, selectable text. An outline of 5 chapters, each with 2 or 3 sections
//                         (18 entries). Chapter n begins on page 8(n−1)+1: 1, 9, 17, 25, 33. Every page carries
//                         a word of its own: marker001 … marker040.
//   fixture-plain.pdf     12 pages, no outline; plain001 … plain012.
//   fixture-book.txt      a plain text: a "Title:" line, an "Author:" line, six chapters.
//   fixture-note.md       a short Markdown file with two headings; notemark001, notemark002.
//   fixture-drop.txt      a short plain text of one chapter; dropmark001.
//   fixture-image.png     a small picture, 96 × 64.
//
// What is where is also written to fixtures.json, for tests that would rather read than remember.

import AppKit
import CoreText
import PDFKit

func fail(_ text: String) -> Never {
    FileHandle.standardError.write(Data("make-fixtures: \(text)\n".utf8))
    exit(1)
}

guard CommandLine.arguments.count >= 2 else { fail("usage: make-fixtures <folder>") }
let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
do {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
} catch {
    fail("cannot make \(folder.path): \(error.localizedDescription)")
}

// ------------------------------------------------------------------ words
/// The same "random" numbers every time.
struct Dice {
    var state: UInt64
    mutating func next() -> UInt64 {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return state >> 33
    }
    mutating func pick<T>(_ list: [T]) -> T { list[Int(next() % UInt64(list.count))] }
}

let subjects = ["the sequence", "a fair coin", "the sample mean", "every bounded function", "the random walk", "a careful reader", "the partial sum", "this estimate", "the chain", "an independent trial", "the limit", "a single step", "the variance", "the same argument", "a small change"]
let verbs = ["converges to", "depends on", "is bounded by", "returns to", "differs from", "approaches", "is measured against", "leads back to", "is determined by", "says nothing about", "agrees with", "settles near"]
let objects = ["the expected value", "its starting point", "the number of trials", "a constant that we may choose", "the previous state alone", "the sum of the others", "a quantity of the same order", "what the theorem promises", "the square root of the time", "the first of the two bounds", "an event of small probability", "the average over many runs"]
let tails = ["as the number of steps grows", "whenever the conditions hold", "with probability one", "for all but finitely many cases", "which is what we set out to show", "and the proof is short", "though not uniformly", "in the sense made precise below", "by the inequality above", "once the tail has been cut off"]

func sentence(_ dice: inout Dice) -> String {
    let s = "\(dice.pick(subjects)) \(dice.pick(verbs)) \(dice.pick(objects)) \(dice.pick(tails))."
    return s.prefix(1).uppercased() + s.dropFirst()
}

func paragraph(_ dice: inout Dice, sentences: Int) -> String {
    (0..<sentences).map { _ in sentence(&dice) }.joined(separator: " ")
}

// ------------------------------------------------------------------ pages
let pageSize = CGSize(width: 432, height: 648) // 6 × 9 inches: a book's page
let margin: CGFloat = 54

struct Fonts {
    static let body = NSFont(name: "Georgia", size: 11) ?? NSFont.systemFont(ofSize: 11)
    static let chapter = NSFont(name: "Georgia-Bold", size: 20) ?? NSFont.boldSystemFont(ofSize: 20)
    static let section = NSFont(name: "Georgia-Bold", size: 13) ?? NSFont.boldSystemFont(ofSize: 13)
    static let small = NSFont(name: "Georgia-Italic", size: 9) ?? NSFont.systemFont(ofSize: 9)
}

func styled(_ text: String, _ font: NSFont, spacingAfter: CGFloat = 8, lineSpacing: CGFloat = 3, alignment: NSTextAlignment = .left) -> NSAttributedString {
    let style = NSMutableParagraphStyle()
    style.paragraphSpacing = spacingAfter
    style.lineSpacing = lineSpacing
    style.alignment = alignment
    return NSAttributedString(string: text + "\n", attributes: [.font: font, .paragraphStyle: style, .foregroundColor: NSColor.black])
}

func draw(_ text: NSAttributedString, in rect: CGRect, _ context: CGContext) {
    let setter = CTFramesetterCreateWithAttributedString(text)
    let frame = CTFramesetterCreateFrame(setter, CFRange(location: 0, length: 0), CGPath(rect: rect, transform: nil), nil)
    CTFrameDraw(frame, context)
}

struct Page {
    var heading: String?
    var subheading: String?
    var paragraphs: [String]
    var footer: String
}

func writePDF(_ pages: [Page], to url: URL, title: String, author: String) {
    var box = CGRect(origin: .zero, size: pageSize)
    let info: [CFString: Any] = [kCGPDFContextTitle: title, kCGPDFContextAuthor: author, kCGPDFContextCreator: "Folio test fixtures"]
    guard let context = CGContext(url as CFURL, mediaBox: &box, info as CFDictionary) else { fail("cannot write \(url.path)") }
    for page in pages {
        context.beginPDFPage(nil)
        let text = NSMutableAttributedString()
        if let heading = page.heading { text.append(styled(heading, Fonts.chapter, spacingAfter: 16)) }
        if let sub = page.subheading { text.append(styled(sub, Fonts.section, spacingAfter: 10)) }
        for p in page.paragraphs { text.append(styled(p, Fonts.body, spacingAfter: 9)) }
        draw(text, in: CGRect(x: margin, y: margin + 24, width: pageSize.width - 2 * margin, height: pageSize.height - 2 * margin - 24), context)
        draw(styled(page.footer, Fonts.small, alignment: .center), in: CGRect(x: margin, y: margin - 18, width: pageSize.width - 2 * margin, height: 24), context)
        context.endPDFPage()
    }
    context.closePDF()
}

// ------------------------------------------------------------------ fixture-outline.pdf
struct Chapter {
    let title: String
    let sections: [String]
}

let chapters = [
    Chapter(title: "Counting and Chance", sections: ["Permutations", "Binomial Coefficients", "Conditional Probability"]),
    Chapter(title: "Random Variables", sections: ["Expectation", "Variance and Moments"]),
    Chapter(title: "Limit Theorems", sections: ["The Weak Law", "The Strong Law", "The Central Limit Theorem"]),
    Chapter(title: "Markov Chains", sections: ["Transition Matrices", "Stationary Distributions"]),
    Chapter(title: "Brownian Motion", sections: ["Random Walks", "Scaling Limits", "The Reflection Principle"]),
]
let pagesPerChapter = 8
// on which page of its chapter a section begins (the chapter's first page is 0)
func sectionOffsets(_ count: Int) -> [Int] { count == 3 ? [1, 3, 5] : [2, 5] }

var outlinePages: [Page] = []
var outlineEntries: [[String: Any]] = [] // what the outline must say: title, page (from 1), depth
for (c, chapter) in chapters.enumerated() {
    let first = c * pagesPerChapter
    let offsets = sectionOffsets(chapter.sections.count)
    outlineEntries.append(["title": "\(c + 1). \(chapter.title)", "page": first + 1, "depth": 0])
    for (s, name) in chapter.sections.enumerated() {
        outlineEntries.append(["title": "\(c + 1).\(s + 1) \(name)", "page": first + offsets[s] + 1, "depth": 1])
    }
    for p in 0..<pagesPerChapter {
        let number = first + p + 1
        var dice = Dice(state: UInt64(number) &* 7919)
        let marker = String(format: "marker%03d", number)
        var paragraphs = [paragraph(&dice, sentences: 4)]
        paragraphs.append("This is page \(number) of 40, in chapter \(c + 1). The word that belongs to this page and to no other is \(marker). " + paragraph(&dice, sentences: 2))
        paragraphs.append(paragraph(&dice, sentences: 5))
        if p != 0 { paragraphs.append(paragraph(&dice, sentences: 4)) }
        let section = offsets.firstIndex(of: p)
        outlinePages.append(Page(
            heading: p == 0 ? "Chapter \(c + 1)\n\(chapter.title)" : nil,
            subheading: section.map { "\(c + 1).\($0 + 1)  \(chapter.sections[$0])" },
            paragraphs: paragraphs,
            footer: "\(number)"
        ))
    }
}
let outlineURL = folder.appendingPathComponent("fixture-outline.pdf")
writePDF(outlinePages, to: outlineURL, title: "A Short Course in Probability", author: "Folio Fixtures")

// … and its outline, which PDFKit writes
guard let document = PDFDocument(url: outlineURL) else { fail("cannot read back \(outlineURL.path)") }
let root = PDFOutline()
var parent: PDFOutline?
for entry in outlineEntries {
    guard let title = entry["title"] as? String, let number = entry["page"] as? Int, let depth = entry["depth"] as? Int,
          let page = document.page(at: number - 1) else { fail("no page for \(entry)") }
    let item = PDFOutline()
    item.label = title
    item.destination = PDFDestination(page: page, at: CGPoint(x: 0, y: pageSize.height))
    if depth == 0 {
        root.insertChild(item, at: root.numberOfChildren)
        parent = item
    } else if let parent {
        parent.insertChild(item, at: parent.numberOfChildren)
    }
}
document.outlineRoot = root
guard document.write(to: outlineURL) else { fail("cannot write \(outlineURL.path)") }

// ------------------------------------------------------------------ fixture-plain.pdf
var plainPages: [Page] = []
for number in 1...12 {
    var dice = Dice(state: UInt64(number) &* 104729)
    let marker = String(format: "plain%03d", number)
    plainPages.append(Page(
        heading: number == 1 ? "Notes Without an Outline" : nil,
        subheading: nil,
        paragraphs: [
            paragraph(&dice, sentences: 4),
            "This is page \(number) of 12. The word that belongs to this page and to no other is \(marker). " + paragraph(&dice, sentences: 2),
            paragraph(&dice, sentences: 5),
            paragraph(&dice, sentences: 3),
        ],
        footer: "\(number)"
    ))
}
writePDF(plainPages, to: folder.appendingPathComponent("fixture-plain.pdf"), title: "Notes Without an Outline", author: "Folio Fixtures")

// ------------------------------------------------------------------ fixture-book.txt
let numerals = ["I", "II", "III", "IV", "V", "VI"]
let chapterNames = ["The Lighthouse", "A Letter Arrives", "Across the Water", "The Locked Room", "What the Tide Left", "Home Again"]
let storySubjects = ["the keeper", "her brother", "the old boatman", "a stranger from the mainland", "the youngest of the three", "nobody on the island"]
let storyVerbs = ["remembered", "would not speak of", "had long expected", "wrote down", "looked for", "could hardly believe"]
let storyObjects = ["the night of the storm", "the letter with the green seal", "what the lamp had shown", "the name on the door", "the sound beneath the stairs", "the promise made in spring"]
let storyTails = ["and said so plainly", "though the wind was rising", "before the others came down", "while the kettle sang", "as the light went round", "and that was the end of it"]
var text = "Title: The Keeper of Harrow Light\nAuthor: Ada Fixture\n\n"
for (i, name) in chapterNames.enumerated() {
    var dice = Dice(state: UInt64(i + 1) &* 15485863)
    text += "\n\nCHAPTER \(numerals[i]). \(name)\n\n"
    for p in 0..<7 {
        var sentences: [String] = []
        if p == 0 { sentences.append("This is chapter \(i + 1), and its own word is bookmark\(String(format: "%03d", i + 1)).") }
        for _ in 0..<5 {
            let s = "\(dice.pick(storySubjects)) \(dice.pick(storyVerbs)) \(dice.pick(storyObjects)) \(dice.pick(storyTails))."
            sentences.append(s.prefix(1).uppercased() + s.dropFirst())
        }
        // lines cut at about seventy letters, as a typist left them
        var line = ""
        for word in sentences.joined(separator: " ").split(separator: " ") {
            if line.count + word.count + 1 > 70 {
                text += line + "\n"
                line = String(word)
            } else {
                line += (line.isEmpty ? "" : " ") + word
            }
        }
        text += line + "\n\n"
    }
}
do {
    try text.write(to: folder.appendingPathComponent("fixture-book.txt"), atomically: true, encoding: .utf8)
} catch {
    fail("cannot write fixture-book.txt: \(error.localizedDescription)")
}

// ------------------------------------------------------------------ fixture-note.md, fixture-drop.txt
func shortText(_ seed: UInt64, paragraphs: Int, first: String) -> String {
    var dice = Dice(state: seed)
    var out = ""
    for p in 0..<paragraphs {
        var sentences: [String] = p == 0 ? [first] : []
        for _ in 0..<4 {
            let s = "\(dice.pick(storySubjects)) \(dice.pick(storyVerbs)) \(dice.pick(storyObjects)) \(dice.pick(storyTails))."
            sentences.append(s.prefix(1).uppercased() + s.dropFirst())
        }
        out += sentences.joined(separator: " ") + "\n\n"
    }
    return out
}
let note = "# Field Notes on Tides\n\n## Spring Tides\n\n" + shortText(104729, paragraphs: 3, first: "The word for this part is notemark001.")
    + "## Neap Tides\n\n" + shortText(1299709, paragraphs: 3, first: "The word for this part is notemark002.")
let dropped = "Title: A Leaf Let Fall\nAuthor: Ada Fixture\n\n\n\nCHAPTER I. Falling\n\n" + shortText(7919, paragraphs: 5, first: "This text is the one that tests drop, and its own word is dropmark001.")
do {
    try note.write(to: folder.appendingPathComponent("fixture-note.md"), atomically: true, encoding: .utf8)
    try dropped.write(to: folder.appendingPathComponent("fixture-drop.txt"), atomically: true, encoding: .utf8)
} catch {
    fail("cannot write the short texts: \(error.localizedDescription)")
}

// ------------------------------------------------------------------ fixture-image.png
let imageWidth = 96
let imageHeight = 64
guard let space = CGColorSpace(name: CGColorSpace.sRGB),
      let picture = CGContext(data: nil, width: imageWidth, height: imageHeight, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
else { fail("no canvas") }
let quarters: [(CGRect, CGColor)] = [
    (CGRect(x: 0, y: 32, width: 48, height: 32), CGColor(red: 0.82, green: 0.15, blue: 0.18, alpha: 1)),
    (CGRect(x: 48, y: 32, width: 48, height: 32), CGColor(red: 0.13, green: 0.35, blue: 0.27, alpha: 1)),
    (CGRect(x: 0, y: 0, width: 48, height: 32), CGColor(red: 0.85, green: 0.68, blue: 0.32, alpha: 1)),
    (CGRect(x: 48, y: 0, width: 48, height: 32), CGColor(red: 0.90, green: 0.89, blue: 0.86, alpha: 1)),
]
for (rect, color) in quarters {
    picture.setFillColor(color)
    picture.fill(rect)
}
picture.setFillColor(CGColor(red: 0.1, green: 0.1, blue: 0.09, alpha: 1))
picture.fillEllipse(in: CGRect(x: 36, y: 20, width: 24, height: 24))
guard let image = picture.makeImage(), let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { fail("no picture") }
do {
    try png.write(to: folder.appendingPathComponent("fixture-image.png"), options: .atomic)
} catch {
    fail("cannot write fixture-image.png: \(error.localizedDescription)")
}

// ------------------------------------------------------------------ fixtures.json
let facts: [String: Any] = [
    "fixture-outline.pdf": [
        "pages": 40, "title": "A Short Course in Probability", "author": "Folio Fixtures",
        "marker": "markerNNN on page NNN (marker001 … marker040)",
        "chapterPages": chapters.indices.map { $0 * pagesPerChapter + 1 },
        "outline": outlineEntries,
    ] as [String: Any],
    "fixture-plain.pdf": ["pages": 12, "title": "Notes Without an Outline", "marker": "plainNNN on page NNN (plain001 … plain012)", "outline": [] as [Any]] as [String: Any],
    "fixture-book.txt": ["title": "The Keeper of Harrow Light", "author": "Ada Fixture", "chapters": chapterNames, "marker": "bookmarkNNN in chapter NNN (bookmark001 … bookmark006)"] as [String: Any],
    "fixture-note.md": ["marker": "notemark001, notemark002", "headings": ["Field Notes on Tides", "Spring Tides", "Neap Tides"]] as [String: Any],
    "fixture-drop.txt": ["title": "A Leaf Let Fall", "author": "Ada Fixture", "marker": "dropmark001"] as [String: Any],
    "fixture-image.png": ["width": imageWidth, "height": imageHeight],
]
do {
    try JSONSerialization.data(withJSONObject: facts, options: [.prettyPrinted, .sortedKeys]).write(to: folder.appendingPathComponent("fixtures.json"), options: .atomic)
} catch {
    fail("cannot write fixtures.json: \(error.localizedDescription)")
}
print("fixtures: \(folder.path)")
