// swap A B: what stood at A stands at B afterwards, and the other way round, in one step (macos/build.sh --install).
// Two moves one after the other would leave a moment without any app, and an install that is ended just then would
// leave none at all. → 0; or 1 and why it could not be done, with both where they were.
import Foundation

let args = CommandLine.arguments
guard args.count == 3 else {
    FileHandle.standardError.write(Data("swap A B\n".utf8))
    exit(64)
}
if renamex_np(args[1], args[2], UInt32(RENAME_SWAP)) != 0 {
    FileHandle.standardError.write(Data("swap: \(String(cString: strerror(errno)))\n".utf8))
    exit(1)
}
