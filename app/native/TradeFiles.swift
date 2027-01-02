import Foundation
import WebKit

/// One replaceable tape per instrument, independent of session snapshots.
@MainActor
final class TradeFiles: NSObject, WKScriptMessageHandlerWithReply {
  private let root: URL
  private let io = DispatchQueue(label: "local.plamen.MicroReplay.Trades", qos: .userInitiated)

  init(_ directory: URL) { root = directory.appendingPathComponent("Trades", isDirectory: true) }

  func userContentController(
    _ content: WKUserContentController,
    didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void
  ) {
    if message.frameInfo.isMainFrame, let arg = message.body as? [String: String],
      arg["action"]?.hasPrefix("market") == true {
      let folder = root
      io.async {
        do {
          let response = try PersonalMarketFiles.handle(arg,root:folder)
          DispatchQueue.main.async { replyHandler(response,nil) }
        } catch {
          DispatchQueue.main.async { replyHandler(nil,"Could not access local market files. Check storage and reopen Toptick.") }
        }
      }
      return
    }
    guard message.frameInfo.isMainFrame, let arg = message.body as? [String: String],
      let symbol = arg["symbol"], ["NQ", "MNQ"].contains(symbol),
      let action = arg["action"], ["load", "save", "remove"].contains(action)
    else {
      replyHandler(nil, "Invalid local tape request.")
      return
    }
    let folder = root
    let path = folder.appendingPathComponent(symbol + ".json")
    io.async {
      do {
        let fm = FileManager.default
        // Allow for JSON escaping and metadata around the 128 MiB CSV.
        let tapeLimit = 256 * 1024 * 1024
        var result = ""
        if action == "save" {
          guard let value = arg["value"], !value.isEmpty, value.utf8.count <= tapeLimit,
            let json = try JSONSerialization.jsonObject(with: Data(value.utf8)) as? [String: String],
            let text = json["text"], !text.isEmpty,
            ["ET", "UTC"].contains(json["zone"] ?? ""),
            ["standard", "databento"].contains(json["sides"] ?? "")
          else { throw CocoaError(.fileReadCorruptFile) }
          try fm.createDirectory(at: folder, withIntermediateDirectories: true)
          try value.write(to: path, atomically: true, encoding: .utf8)
        } else {
          do {
            if action == "remove" {
              try fm.removeItem(at: path)
            } else {
              let attributes = try fm.attributesOfItem(atPath: path.path)
              guard attributes[.type] as? FileAttributeType == .typeRegular,
                let size = attributes[.size] as? NSNumber, (1...tapeLimit).contains(size.intValue)
              else { throw CocoaError(.fileReadCorruptFile) }
              result = try String(contentsOf: path, encoding: .utf8)
            }
          } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            // No saved import for this instrument.
          }
        }
        let response = result
        DispatchQueue.main.async { replyHandler(response, nil) }
      } catch {
        DispatchQueue.main.async { replyHandler(nil, "Could not " + action + " the local " + symbol + " tape.") }
      }
    }
  }
}

/// Only the index is mutable. An interrupted or invalid import leaves the last
/// committed pages visible, outside the app resources and session snapshots.
enum PersonalMarketFiles {
  private struct Index: Decodable {
    struct Page: Decodable { let id: String; let size: Int }
    let version: Int
    let symbol: String
    let pages: [String: Page]
    let hours: Page
    let days: [String: [Int]]
  }

  static func handle(_ arg: [String:String], root: URL) throws -> String {
    let bad = CocoaError(.fileReadCorruptFile)
    guard let symbol = arg["symbol"],
      ["EURUSD","GBPJPY","GBPUSD","USDJPY","AUDUSD","NZDUSD","EURGBP","BTCUSDT"].contains(symbol),
      let action = arg["action"] else { throw bad }
    let fm = FileManager.default
    let dir = root.appendingPathComponent("Markets", isDirectory:true)
      .appendingPathComponent(symbol, isDirectory:true)
    let file = dir.appendingPathComponent("index.json")
    let pageLimit = 18 * 1024 * 1024, indexLimit = 2 * 1024 * 1024
    func part(_ id: String) throws -> URL {
      guard id.utf8.count == 32, id.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
      else { throw bad }
      return dir.appendingPathComponent(id + ".bin")
    }
    func size(_ path: URL, _ limit: Int) throws -> Int {
      let attributes = try fm.attributesOfItem(atPath: path.path)
      guard attributes[.type] as? FileAttributeType == .typeRegular,
        let n = attributes[.size] as? NSNumber, (1...limit).contains(n.intValue)
      else { throw bad }
      return n.intValue
    }
    func index() throws -> String {
      do {
        _ = try size(file,indexLimit)
        return try String(contentsOf: file, encoding:.utf8)
      } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
        return ""
      }
    }
    if action == "marketIndex" { return try index() }
    if action == "marketRead" {
      let path = try part(arg["id"] ?? "")
      _ = try size(path,pageLimit)
      return try Data(contentsOf:path).base64EncodedString()
    }
    guard let value = arg["value"] else { throw bad }
    if action == "marketWrite" {
      guard value.utf8.count <= pageLimit * 4 / 3, let data = Data(base64Encoded:value),
        !data.isEmpty, data.count <= pageLimit else { throw bad }
      let id = UUID().uuidString.lowercased().replacingOccurrences(of:"-",with:"")
      try fm.createDirectory(at:dir,withIntermediateDirectories:true)
      try data.write(to:part(id),options:.atomic)
      return id
    }
    guard value.utf8.count <= indexLimit else { throw bad }
    let raw = try index()
    let decoder = JSONDecoder()
    if action == "marketClean" {
      for id in try decoder.decode([String].self,from:Data(value.utf8)) where !raw.contains(id) {
        try? fm.removeItem(at:part(id))
      }
      return ""
    }
    guard action == "marketCommit" else { throw bad }
    let next = try decoder.decode(Index.self,from:Data(value.utf8))
    let previous = raw.isEmpty ? "" : try decoder.decode(Index.self,from:Data(raw.utf8)).hours.id
    guard next.version == 1, next.symbol == symbol, !next.pages.isEmpty, !next.days.isEmpty,
      previous == arg["previous"] else { throw bad }
    for ref in [next.hours] + Array(next.pages.values) {
      guard try size(part(ref.id),pageLimit) == ref.size else { throw bad }
    }
    try value.write(to:file, atomically:true, encoding:.utf8)
    return ""
  }
}
