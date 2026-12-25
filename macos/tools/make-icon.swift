// Folio for macOS: the app icon, made at build time from the web app's own icon (icons/icon-512.png, a square
// picture that fills its whole frame).
//
//   make-icon <source.png> <AppIcon.iconset> [<preview.png>]
//
// A Mac icon is not a full square: on a 1024 canvas the artwork sits in a centred 824 × 824 "squircle" (corner
// radius about 185, with the continuous curve the system's own icons have) and casts a soft shadow, so that it has
// the same weight in the Dock as its neighbours. Every size of the icon set is written; build.sh turns the set
// into AppIcon.icns with iconutil.

import CoreGraphics
import Foundation
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

func fail(_ text: String) -> Never {
    FileHandle.standardError.write(Data("make-icon: \(text)\n".utf8))
    exit(1)
}

let args = CommandLine.arguments
guard args.count >= 3 else { fail("usage: make-icon <source.png> <AppIcon.iconset> [<preview.png>]") }
let sourceURL = URL(fileURLWithPath: args[1])
let setURL = URL(fileURLWithPath: args[2], isDirectory: true)

guard let source = CGImageSourceCreateWithURL(sourceURL as CFURL, nil), let art = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    fail("cannot read \(sourceURL.path)")
}
guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { fail("no sRGB") }

func canvas(_ side: Int) -> CGContext {
    guard let c = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { fail("no canvas of \(side)") }
    c.interpolationQuality = .high
    return c
}

/// The whole icon on a 1024 canvas.
func master() -> CGImage {
    let side = 1024
    let c = canvas(side)
    let plate = CGRect(x: 100, y: 100, width: 824, height: 824)
    let shape = RoundedRectangle(cornerRadius: 185.4, style: .continuous).path(in: plate).cgPath

    // the shadow the plate casts (downwards: this canvas has its origin at the bottom)
    c.saveGState()
    c.setShadow(offset: CGSize(width: 0, height: -10), blur: 22, color: CGColor(red: 0, green: 0, blue: 0, alpha: 0.32))
    c.addPath(shape)
    c.setFillColor(CGColor(red: 0.10, green: 0.16, blue: 0.13, alpha: 1))
    c.fillPath()
    c.restoreGState()

    // the artwork, cut to the plate
    c.saveGState()
    c.addPath(shape)
    c.clip()
    c.draw(art, in: plate)
    // a breath of light along the top edge and of shade along the bottom, as a cut plate has
    if let glow = CGGradient(colorsSpace: space, colors: [
        CGColor(red: 1, green: 1, blue: 1, alpha: 0.10), CGColor(red: 1, green: 1, blue: 1, alpha: 0), CGColor(red: 0, green: 0, blue: 0, alpha: 0), CGColor(red: 0, green: 0, blue: 0, alpha: 0.10),
    ] as CFArray, locations: [0, 0.06, 0.94, 1]) {
        c.drawLinearGradient(glow, start: CGPoint(x: 0, y: plate.maxY), end: CGPoint(x: 0, y: plate.minY), options: [])
    }
    c.restoreGState()

    // a hairline, so that the plate keeps its edge on a background of its own colour
    c.addPath(RoundedRectangle(cornerRadius: 185.4 - 0.5, style: .continuous).path(in: plate.insetBy(dx: 0.5, dy: 0.5)).cgPath)
    c.setStrokeColor(CGColor(red: 0, green: 0, blue: 0, alpha: 0.18))
    c.setLineWidth(1)
    c.strokePath()

    guard let image = c.makeImage() else { fail("no picture") }
    return image
}

func write(_ image: CGImage, to url: URL) {
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else { fail("cannot write \(url.path)") }
    CGImageDestinationAddImage(dest, image, nil)
    if !CGImageDestinationFinalize(dest) { fail("cannot write \(url.path)") }
}

/// Smaller, by halves as far as that goes: each step then averages whole pixels, and nothing shimmers.
func scaled(_ image: CGImage, to side: Int) -> CGImage {
    var current = image
    while current.width / 2 >= side, current.width % 2 == 0 {
        let half = canvas(current.width / 2)
        half.draw(current, in: CGRect(x: 0, y: 0, width: current.width / 2, height: current.width / 2))
        guard let next = half.makeImage() else { fail("no picture") }
        current = next
    }
    if current.width == side { return current }
    let c = canvas(side)
    c.draw(current, in: CGRect(x: 0, y: 0, width: side, height: side))
    guard let out = c.makeImage() else { fail("no picture") }
    return out
}

let big = master()
try? FileManager.default.removeItem(at: setURL)
do {
    try FileManager.default.createDirectory(at: setURL, withIntermediateDirectories: true)
} catch {
    fail("cannot make \(setURL.path): \(error.localizedDescription)")
}
// (name, pixels)
let sizes: [(String, Int)] = [
    ("icon_16x16", 16), ("icon_16x16@2x", 32), ("icon_32x32", 32), ("icon_32x32@2x", 64), ("icon_128x128", 128),
    ("icon_128x128@2x", 256), ("icon_256x256", 256), ("icon_256x256@2x", 512), ("icon_512x512", 512), ("icon_512x512@2x", 1024),
]
var made: [Int: CGImage] = [1024: big]
for (name, side) in sizes {
    let image = made[side] ?? scaled(big, to: side)
    made[side] = image
    write(image, to: setURL.appendingPathComponent(name + ".png"))
}
if args.count > 3 { write(big, to: URL(fileURLWithPath: args[3])) }
print("icon set: \(setURL.path)")
