import Foundation
import WebKit

/// The web view can request only these operations, never a URL, path or request headers.
/// Keep market data outside the signed bundle and independent of the session store.
@MainActor
final class WeeklyBridge: NSObject, WKScriptMessageHandlerWithReply {
  private let storage: URL
  private let preference: String
  private var busy = Set<WeeklyData.Symbol>()
  private let offlineTest: Bool
  private let qa: Bool

  init(directory: URL, qa: Bool) {
    self.qa = qa
    offlineTest = qa && CommandLine.arguments.contains("--ticks-test")
    storage = directory.appendingPathComponent("Weekly", isDirectory: true)
    preference = qa ? "QAWeeklyDisabled" : "WeeklyDisabled"
  }

  func userContentController(
    _ content: WKUserContentController,
    didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void
  ) {
    guard message.frameInfo.isMainFrame, let action = message.body as? String else {
      replyHandler(nil, "Unknown data operation.")
      return
    }
    let market = WeeklyData.MarketAction(action)
    guard market != nil || ["load", "auto", "check", "enable", "disable"].contains(action) else {
      replyHandler(nil, "Unknown data operation.")
      return
    }
    let defaults = UserDefaults.standard
    if action == "enable" || action == "disable" {
      defaults.set(action == "disable", forKey: preference)
      replyHandler(action == "enable", nil)
      return
    }
    let enabled = !offlineTest && !defaults.bool(forKey: preference)
    guard action != "auto" || enabled else { replyHandler(nil, nil); return }
    let symbol = market?.symbol ?? .NQ
    let write = action != "load" && market?.operation != .load
    guard !write || busy.insert(symbol).inserted else {
      replyHandler(nil, "A data check is already running.")
      return
    }
    let path = storage, testing = qa
    Task {
      defer { if write { busy.remove(symbol) } }
      do {
        let response = try await Task.detached(priority: .utility) { () throws -> String in
          let data = WeeklyData(directory: path, credential: {
            guard !testing, try LSEKeychain.connected() else { throw LSEFailure.key }
            return try LSEKeychain.load()
          }, events: { try await PersonalCalendar.events(now: $0, key: $1) })
          var result: [String: Any]
          if let market {
            result = try await data.market(market)
          } else if action == "load" {
            result = data.snapshot()
          } else {
            result = await data.refresh(force: action == "check")
          }
          if market == nil { result["enabled"] = enabled }
          let encoded = try JSONSerialization.data(withJSONObject: result)
          return String(decoding: encoded, as: UTF8.self)
        }.value
        replyHandler(response, nil)
      } catch {
        replyHandler(nil, "Could not read the weekly market cache. Your saved sessions are intact.")
      }
    }
  }
}
