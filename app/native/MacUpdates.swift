import AppKit
import Sparkle
import WebKit

/// Only Sparkle chooses, verifies and installs packages. The primary view can
/// inspect preferences and request the same four operations as the app menu.
@MainActor
final class MacUpdates: NSObject, SPUUpdaterDelegate, WKScriptMessageHandlerWithReply {
  weak var primary: WKWebView?
  private var controller: SPUStandardUpdaterController!
  private var automatic: NSMenuItem?
  private var status: NSMenuItem?
  private var testing = false

  private var last: [String: Any]?
  var display: (([String: Any]) -> Void)? {
    didSet { if let last { display?(last) } }
  }

  private func report(_ stage: String, _ text: String, version: String? = nil, code: Int? = nil) {
    guard !testing else { return }
    var value: [String: Any] = ["stage": stage]
    if let version { value["version"] = version }
    if let code { value["code"] = code }
    last = value
    status?.title = text
    status?.action = #selector(revealStatus)
    status?.target = self
    publishPreferences()
    display?(value)
  }

  private var snapshot: [String: Any] {
    let updater = controller.updater
    let checks = updater.automaticallyChecksForUpdates
    let downloads = updater.automaticallyDownloadsUpdates
    var state: [String: Any] = [
      "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
      "mode": automatic == nil ? "manual" : "installed",
      "enabled": checks && downloads,
      "checksOnly": checks && !downloads,
      "checked": Int(updater.lastUpdateCheckDate?.timeIntervalSince1970 ?? 0),
      "stage": last?["stage"] as? String ?? "idle"
    ]
    state["target"] = last?["version"]
    state["code"] = last?["code"]
    return state
  }

  private func publishPreferences() {
    guard let primary, !testing else { return }
    primary.callAsyncJavaScript(
      "window.dispatchEvent(new CustomEvent('toptick-update-change', {detail: state}))",
      arguments: ["state": snapshot], in: nil, in: .page, completionHandler: nil)
  }

  func userContentController(
    _ content: WKUserContentController,
    didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void
  ) {
    guard !testing, let primary, message.webView === primary, message.frameInfo.isMainFrame,
      let action = message.body as? String, controller != nil else {
      replyHandler(nil, "App updates unavailable.")
      return
    }
    switch action {
    case "status": break
    case "enable", "disable":
      guard automatic != nil else { replyHandler(nil, "App updates unavailable."); return }
      setAutomatic(action == "enable")
    case "check":
      guard automatic != nil, controller.updater.canCheckForUpdates else {
        replyHandler(nil, "Update check unavailable.")
        return
      }
      controller.updater.checkForUpdates()
    default:
      replyHandler(nil, "Unknown update option.")
      return
    }
    replyHandler(snapshot, nil)
  }

  @objc private func revealStatus() {
    if var value = last {
      value["reveal"] = true
      display?(value)
    }
  }

  static func issue(_ error: NSError) -> Int? {
    if error.domain == NSURLErrorDomain { return error.code == NSURLErrorCancelled ? nil : 101 }
    if error.domain == NSCocoaErrorDomain {
      if error.code == NSFileWriteOutOfSpaceError { return 103 }
      if error.code == NSFileWriteNoPermissionError { return 104 }
      if error.code == NSUserCancelledError { return nil }
    }
    if let cause = error.userInfo[NSUnderlyingErrorKey] as? NSError, let code = issue(cause), code != 107 {
      return code
    }
    guard error.domain == SUSparkleErrorDomain else { return 107 }
    switch error.code {
    case 1001, 4007, 4008: return nil
    case 1002, 1004, 2001: return 101
    case 1000, 3000...3002, 4006, 4009: return 102
    case 2000, 4000, 4001, 4012: return 104
    case 4002...4005, 4010: return 105
    case 1...7, 1003, 1005: return 106
    default: return 107
    }
  }

  private func failure(_ error: Error) {
    if let code = Self.issue(error as NSError) {
      report("error", "Update failed · TT-\(code)", code: code)
    } else {
      report("idle", "Toptick · Update dismissed")
    }
  }

  func install(in menu: NSMenu, probe: Bool) {
    testing = probe
    controller = SPUStandardUpdaterController(
      startingUpdater: false, updaterDelegate: self, userDriverDelegate: nil)
    if !testing {
      let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
      let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
      status = menu.addItem(withTitle: "Toptick \(version) (\(build))", action: nil, keyEquivalent: "")
    }
    do {
      try controller.updater.start()
    } catch {
      if probe { print("FAIL Sparkle startup", error); exit(1) }
      failure(error)
      NSLog("Application updates unavailable: %@", error.localizedDescription)
      return
    }
    if probe {
      DispatchQueue.main.async { self.probeWhenReady() }
      DispatchQueue.main.asyncAfter(deadline: .now() + 55) {
        print("FAIL Sparkle feed timeout")
        exit(1)
      }
      return
    }
    let item = menu.addItem(withTitle: "Check for App Updates…",
      action: #selector(SPUStandardUpdaterController.checkForUpdates(_:)), keyEquivalent: "")
    item.target = controller
    automatic = menu.addItem(withTitle: "Automatic App Updates",
      action: #selector(toggleAutomatic), keyEquivalent: "")
    automatic?.target = self
    syncMenu()
  }

  // Startup can briefly query the status of an earlier installation. Sparkle
  // ignores probes made during that session. Never force a second update cycle.
  private func probeWhenReady() {
    if controller.updater.sessionInProgress {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.probeWhenReady() }
    } else {
      controller.updater.checkForUpdateInformation()
    }
  }

  private func syncMenu() {
    let updater = controller.updater
    automatic?.state = !updater.automaticallyChecksForUpdates ? .off :
      (updater.automaticallyDownloadsUpdates ? .on : .mixed)
  }

  @objc private func toggleAutomatic() {
    let updater = controller.updater
    setAutomatic(!updater.automaticallyChecksForUpdates || !updater.automaticallyDownloadsUpdates)
  }

  private func setAutomatic(_ enable: Bool) {
    let updater = controller.updater
    if !enable { updater.automaticallyDownloadsUpdates = false }
    updater.automaticallyChecksForUpdates = enable
    if enable { updater.automaticallyDownloadsUpdates = true }
    syncMenu()
    publishPreferences()
  }

  func updater(_ updater: SPUUpdater, willInstallUpdateOnQuit item: SUAppcastItem,
    immediateInstallationBlock installHandler: @escaping () -> Void) -> Bool {
    report("ready", "Toptick \(item.displayVersionString) ready · Installs on quit", version: item.displayVersionString)
    // Let Sparkle handle a normal quit without interrupting an active replay.
    return false
  }

  func updater(_ updater: SPUUpdater, mayPerform updateCheck: SPUUpdateCheck) throws {
    if last?["stage"] as? String != "ready" {
      report("checking", "Checking for updates…")
    }
  }

  func updater(_ updater: SPUUpdater, didFindValidUpdate item: SUAppcastItem) {
    report("available", "Update available · \(item.displayVersionString)", version: item.displayVersionString)
  }

  func updater(_ updater: SPUUpdater, willDownloadUpdate item: SUAppcastItem, with request: NSMutableURLRequest) {
    report("download", "Downloading Toptick \(item.displayVersionString)…", version: item.displayVersionString)
  }

  func updater(_ updater: SPUUpdater, didDownloadUpdate item: SUAppcastItem) {
    report("verify", "Verifying update…", version: item.displayVersionString)
  }

  func updater(_ updater: SPUUpdater, willExtractUpdate item: SUAppcastItem) {
    report("prepare", "Preparing update…", version: item.displayVersionString)
  }

  func updater(_ updater: SPUUpdater, willInstallUpdate item: SUAppcastItem) {
    report("install", "Installing Toptick \(item.displayVersionString)…", version: item.displayVersionString)
  }

  func updater(_ updater: SPUUpdater, didFinishUpdateCycleFor check: SPUUpdateCheck, error: Error?) {
    guard !testing else { return }
    syncMenu()
    if let failure = error as NSError? {
      if failure.domain == SUSparkleErrorDomain && failure.code == 1001 {
        report("current", "Toptick · Up to date")
      } else {
        self.failure(failure)
      }
    } else if let stage = last?["stage"] as? String,
      !["ready", "install", "current", "error"].contains(stage) {
      report("idle", "Toptick · Check complete")
    }
  }

  func updater(_ updater: SPUUpdater, didFinishLoading appcast: SUAppcast) {
    guard testing else { return }
    print("PASS Sparkle loaded signed feed, items", appcast.items.count,
      "checks", updater.automaticallyChecksForUpdates,
      "downloads", updater.automaticallyDownloadsUpdates)
    exit(0)
  }

  func updater(_ updater: SPUUpdater, didAbortWithError error: Error) {
    if testing { print("FAIL Sparkle update check", error); exit(1) }
    let cause = error as NSError
    if cause.domain != SUSparkleErrorDomain || cause.code != 1001 { failure(error) }
  }
}
