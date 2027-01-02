import Foundation
@main struct ArchiveTest {
  static func main() throws {
    let root = URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent("ReplayArchive")
    let archive = ReplayArchive(root: root), fm = FileManager.default
    let history = root.appendingPathComponent("History")
    let initial = try archive.index()
    precondition(initial.isEmpty)
    try fm.createDirectory(at: history.appendingPathComponent("MNQ-1"), withIntermediateDirectories: true)
    let manifest = history.appendingPathComponent("index.json")
    try Data(#"{"MNQ-1":{"days":{}}}"#.utf8).write(to: manifest)
    let entries = try archive.index()
    precondition(entries.keys.sorted() == ["MNQ-1"])
    let path = history.appendingPathComponent("MNQ-1/20793.z")
    try Data([1, 2, 3]).write(to: path)
    let bytes = try archive.bytes("MNQ-1", day: 20793)
    precondition(bytes == Data([1, 2, 3]))
    precondition((try? archive.bytes("../index", day: 20793)) == nil)
    try fm.removeItem(at: path)
    try fm.createSymbolicLink(at: path, withDestinationURL: manifest)
    precondition((try? archive.bytes("MNQ-1", day: 20793)) == nil)
    try Data(#"{"NQ-1":{}}"#.utf8).write(to: manifest)
    precondition((try? archive.index()) == nil)
    try fm.removeItem(at: root)
    print("PASS optional Mac archive, index, dates, paths and links")
  }
}
