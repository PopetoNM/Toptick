import AppKit
import Security
import WebKit

// The web layer never handles the API key. Only the native connection sheet
// can change the personal credential. Use the Mac's local login Keychain.
enum LSEKeychain {
  enum Problem: Error { case unavailable }

  private static var query: [String:Any] {
    [kSecClass as String: kSecClassGenericPassword,
     kSecAttrService as String: "local.plamen.Toptick.personal.lse",
     kSecAttrAccount as String: "NASDAQ100"]
  }

  // Only the native connection sheet can import a previous credential.
  // Never overwrite or remove the previous account's Keychain item.
  static func previousAvailable() -> Bool {
    var request = query
    request[kSecAttrService as String] = "local.plamen.MicroReplay.lse"
    return SecItemCopyMatching(request as CFDictionary, nil) == errSecSuccess
  }

  static func connected() throws -> Bool {
    let code = SecItemCopyMatching(query as CFDictionary, nil)
    if code == errSecItemNotFound { return false }
    guard code == errSecSuccess else { throw Problem.unavailable }
    return true
  }

  static func load(previous: Bool = false) throws -> String {
    var request = query
    if previous { request[kSecAttrService as String] = "local.plamen.MicroReplay.lse" }
    request[kSecReturnData as String] = true
    var item: CFTypeRef?
    guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess,
          let value = item as? Data, let key = String(data: value, encoding: .utf8), !key.isEmpty else {
      throw Problem.unavailable
    }
    return key
  }

  static func store(_ key: String) throws {
    let attributes = [kSecValueData as String: Data(key.utf8)]
    var entry = query.merging(attributes) { $1 }
    entry[kSecAttrLabel as String] = "Toptick · London Strategic Edge"
    var status = SecItemAdd(entry as CFDictionary, nil)
    if status == errSecDuplicateItem {
      status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    }
    guard status == errSecSuccess else { throw Problem.unavailable }
  }

  static func remove() throws {
    let status = SecItemDelete(query as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw Problem.unavailable }
  }
}

@MainActor
final class LSETickBridge: NSObject, WKScriptMessageHandlerWithReply {
  private enum InputError: Error { case malformed }
  private let store: LSETickStore
  private let qa: Bool
  private var busy = false

  init(directory: URL, qa: Bool) {
    self.store = LSETickStore(directory: directory.appendingPathComponent("Weekly/LSE-NASDAQ100"))
    self.qa = qa
  }

  private func prompt(micro: Bool) throws -> String? {
    let alert = NSAlert()
    alert.messageText = "Connect London Strategic Edge"
    alert.informativeText = micro
      ? "Use your personal Global Markets key for MNQ and MES candles. This Mac stores it in Keychain. Weekly updates also check for NQ trades when enabled."
      : "Enter your personal Global Markets API key. Toptick keeps it in Keychain and downloads continuous Nasdaq-100 ticks directly to this Mac. The first sync covers seven calendar days. Your weekly update setting controls future checks."
    let input = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 340, height: 26))
    input.placeholderString = "Personal API key"
    alert.accessoryView = input
    alert.window.initialFirstResponder = input
    alert.addButton(withTitle: "Connect")
    alert.addButton(withTitle: "Cancel")
    let previous = LSEKeychain.previousAvailable()
    if previous { alert.addButton(withTitle: "Use previous key") }
    defer { input.stringValue = "" }
    let choice = alert.runModal()
    if previous && choice == .alertThirdButtonReturn { return try LSEKeychain.load(previous: true) }
    guard choice == .alertFirstButtonReturn else { return nil }
    return input.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  func userContentController(
    _ content: WKUserContentController,
    didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void
  ) {
    guard message.frameInfo.isMainFrame, let object = message.body as? [String:Any],
      let action = object["action"] as? String else { replyHandler(nil, "Invalid request."); return }
    let archive = store
    if ["microList","microRead","microFetch"].contains(action) {
      let micro = LSEMicro(directory:archive.directory.deletingLastPathComponent().appendingPathComponent("LSE-Micros"))
      let symbol = object["symbol"] as? String ?? ""
      let days = object["days"] as? [Int] ?? []
      let step = object["step"] as? Int ?? 0
      let week = object["week"] as? Int ?? 0
      let fetch = action == "microFetch"
      if fetch {
        guard !busy, !qa else { replyHandler(nil,"LSE download unavailable."); return }
        busy = true
      }
      Task {
        defer { if fetch { self.busy = false } }
        do {
          let reply = try await Task.detached(priority:.utility) { () throws -> String in
            if action == "microRead" {
              return try micro.read(symbol,days:days,step:step).base64EncodedString()
            }
            func json(_ data: Any) throws -> String {
              String(decoding: try JSONSerialization.data(withJSONObject:data),as:UTF8.self)
            }
            if action == "microList" { return try json(micro.list()) }
            do {
              let client = LSEClient(key:try LSEKeychain.load())
              let block = try await micro.fetch(symbol,week:week,client:client)
              return try json(["page":block.summary])
            } catch LSEFailure.limited(let seconds) {
              return try json(["issue":"limited","seconds":seconds])
            } catch LSEFailure.missing { return try json(["issue":"missing"]) }
              catch LSEFailure.access { return try json(["issue":"access"]) }
              catch LSEFailure.key { return try json(["issue":"key"]) }
              catch is LSEKeychain.Problem { return try json(["issue":"locked"]) }
              catch LSECacheError.capacity { return try json(["issue":"capacity"]) }
              catch LSEFailure.unavailable { return try json(["issue":"unavailable"]) }
              catch { return try json(["issue":"invalid"]) }
          }.value
          replyHandler(reply,nil)
        } catch { replyHandler(nil,"Could not verify local micro futures history.") }
      }
      return
    }
    if let series = LSEDay.Series(rawValue: action), let days = object["days"] as? [Int] {
      Task {
        do {
          let reply = try await Task.detached(priority: .userInitiated) {
            try archive.read(series, days: days).base64EncodedString()
          }.value
          replyHandler(reply, nil)
        } catch { replyHandler(nil, "The local LSE data could not be verified.") }
      }
      return
    }
    guard !busy, ["load","auto","check","connect","microConnect","disconnect","signup"].contains(action),
      !qa || action == "load" else { replyHandler(nil, "Tick data unavailable."); return }
    if action == "signup" {
      NSWorkspace.shared.open(URL(string: "https://londonstrategicedge.com/data#api")!)
      replyHandler(nil, nil)
      return
    }
    if action == "auto" && UserDefaults.standard.bool(forKey: "WeeklyDisabled") {
      replyHandler(nil, nil)
      return
    }
    busy = true
    let testing = qa
    var input: String?
    if action == "connect" || action == "microConnect" {
      do { input = try prompt(micro: action == "microConnect") }
      catch {
        busy = false
        replyHandler(nil, "Keychain unavailable. Your previous key is unchanged.")
        return
      }
      if input == nil { busy = false; replyHandler(nil, nil); return }
    } else if action == "disconnect" {
      let alert = NSAlert()
      alert.messageText = "Disconnect London Strategic Edge?"
      alert.informativeText = "Remove the key from this Mac and stop LSE downloads. Saved history and sessions stay on this Mac."
      alert.addButton(withTitle: "Disconnect")
      alert.addButton(withTitle: "Cancel")
      if alert.runModal() != .alertFirstButtonReturn { busy = false; replyHandler(nil, nil); return }
    }
    let candidate = input
    Task {
      defer { busy = false }
      do {
        let reply = try await Task.detached(priority: .utility) { () throws -> String in
          let now = Int(Date().timeIntervalSince1970)
          if action == "disconnect" { try LSEKeychain.remove() }
          var notice: String?
          var saved = false
          do {
            if let candidate {
              guard (16...512).contains(candidate.utf8.count),
                candidate.utf8.allSatisfy({ (33...126).contains($0) }) else {
                notice = "Check the key format. Paste the complete API key without spaces."
                throw InputError.malformed
              }
              let client = LSEClient(key: candidate)
              // Verify a replacement before changing a working credential.
              if action == "microConnect" {
                try await client.checkFutures()
                try LSEKeychain.store(candidate)
                saved = true
                notice = "Connected to London Strategic Edge."
              } else {
                let latest = try await client.latest()
                try LSEKeychain.store(candidate)
                try await archive.refresh(client, now: now, force: true, preview: latest)
              }
            } else if action == "auto" || action == "check" {
              let force = action == "check"
              if try archive.due(now: now, force: force), try LSEKeychain.connected() {
                try await archive.refresh(LSEClient(key: LSEKeychain.load()), now: now, force: force)
              }
            }
          } catch is LSEKeychain.Problem {
            notice = "Keychain unavailable. Your cached ticks remain on this Mac."
          } catch { notice = notice ?? LSETickStore.message(error) }
          var result = archive.connectionSnapshot(now: now)
          // A locked Keychain must not prevent opening the local archive.
          do {
            result["connected"] = testing ? false : try LSEKeychain.connected()
          } catch {
            result["connected"] = false
            notice = "Keychain unavailable. Your cached ticks remain on this Mac."
          }
          if action == "microConnect" { result["keySaved"] = saved }
          if let notice { result["status"] = notice }
          else if result["connected"] as? Bool == false { result["status"] = "" }
          return String(decoding: try JSONSerialization.data(withJSONObject: result), as: UTF8.self)
        }.value
        replyHandler(reply, nil)
      } catch {
        replyHandler(nil, "Could not read the LSE connection or local index.")
      }
    }
  }
}
