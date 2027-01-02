import Foundation
import WebKit
import zlib

/// The web view can request only installed market dates, never an arbitrary file.
@MainActor
final class TapeReader: NSObject, WKScriptMessageHandlerWithReply {
  private let root: URL
  private let extra = ReplayArchive.markets
  private let archive: ReplayArchive
  private var local = Set<String>()
  private var markets: URL { root.deletingLastPathComponent().appendingPathComponent("Markets") }
  private let io = DispatchQueue(label: "local.plamen.MicroReplay.History", qos: .userInitiated)

  init(_ root: URL, profile: URL) {
    self.root = root
    archive = ReplayArchive(root: profile.appendingPathComponent("ReplayArchive"))
  }

  func userContentController(
    _ content: WKUserContentController,
    didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void
  ) {
    guard message.frameInfo.isMainFrame,
      let arg = message.body as? [String: Any], let key = arg["feed"] as? String
    else {
      replyHandler(nil, "Invalid local history request.")
      return
    }
    if key == "index" {
      do {
        func catalogue(_ folder: URL) throws -> [String: Any] {
          let raw = try Data(contentsOf: folder.appendingPathComponent("index.json"))
          guard let table = try JSONSerialization.jsonObject(with: raw) as? [String: Any] else {
            throw CocoaError(.fileReadCorruptFile)
          }
          return table
        }
        var index = try catalogue(root)
        let additional = try catalogue(markets)
        // A local, reduced archive can retain only the feeds required to
        // restore older sessions. Require the exact signed manifest either way.
        let subset = Bundle.main.object(forInfoDictionaryKey: "ToptickOptionalMarkets") as? [String]
        let expected = subset.map { Set($0) } ?? extra
        guard expected.isSubset(of: extra),
          Set(additional.keys) == Set(expected.map { $0 + "-60" })
        else {
          throw CocoaError(.fileReadCorruptFile)
        }
        index.merge(additional) { initial, _ in initial }
        if index["personalHistory"] as? Bool == true && index.count == 1 {
          let entries = try archive.index()
          local = Set(entries.keys)
          if !entries.isEmpty { index["replayArchive"] = entries }
        }
        let combined = try JSONSerialization.data(withJSONObject: index)
        replyHandler(String(decoding: combined, as: UTF8.self), nil)
      } catch {
        replyHandler(nil, "History index missing. Run the offline installer again.")
        return
      }
      return
    }
    let symbol = String(key.prefix { $0 != "-" })
    let isExtra = extra.contains(symbol)
    let takers = key == "BTCUSDT-takers"
    let source = local.contains(symbol + "-60") || local.contains(symbol + "-1") ? archive : nil
    let rowSize = isExtra && !takers ? 28 : 24
    let base = isExtra ? markets : root
    if ["MNQ-3600", "MES-3600"].contains(key) || (isExtra && key == symbol + "-3600") {
      let path = base.appendingPathComponent(key + ".bin")
      guard let data = try? source?.bytes(key) ?? Data(contentsOf: path), !data.isEmpty,
        data.count <= 4_194_304, data.count % rowSize == 0
      else {
        replyHandler(nil, "Missing hourly chart context.")
        return
      }
      replyHandler(data.base64EncodedString(), nil)
      return
    }
    guard
      takers || ["MNQ-60", "MES-60", "MNQ-1", "MES-1"].contains(key) || (isExtra && key == symbol + "-60"),
      let days = arg["days"] as? [Int], !days.isEmpty, days.count <= (takers ? 1 : key.hasSuffix("-1") ? 12 : 240),
      days.allSatisfy({ (17500...22000).contains($0) })
    else {
      replyHandler(nil, "Invalid date range.")
      return
    }
    let folder = base.appendingPathComponent(key)
    io.async {
      var stream = Data()
      do {
        for day in days {
          let bytes = try source?.bytes(key, day: day) ?? Data(contentsOf: folder.appendingPathComponent("\(day).z"))
          var n = UInt(rowSize * (key.hasSuffix("-1") ? 86400 : 1440))
          var raw = Data(count: Int(n))
          let rc = raw.withUnsafeMutableBytes { dst in
            bytes.withUnsafeBytes { src in
              uncompress(
                dst.bindMemory(to: UInt8.self).baseAddress, &n,
                src.bindMemory(to: UInt8.self).baseAddress, UInt(bytes.count))
            }
          }
          guard rc == Z_OK, n > 0, n % UInt(rowSize) == 0 else {
            throw CocoaError(.fileReadCorruptFile)
          }
          stream.append(raw.prefix(Int(n)))
        }
        let result = stream.base64EncodedString()
        DispatchQueue.main.async { replyHandler(result, nil) }
      } catch {
        DispatchQueue.main.async {
          replyHandler(nil, "A local history file is missing or damaged.")
        }
      }
    }
  }
}
