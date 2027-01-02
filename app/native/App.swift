import AppKit
import WebKit
import UniformTypeIdentifiers

private struct SessionStore {
  private let current: URL
  private let previous: URL
  private(set) var initial: Data?
  private(set) var readOnly = false
  private var rotated = false

  init(_ directory: URL, read: (URL) throws -> Data = { try Data(contentsOf: $0) }) {
    current = directory.appendingPathComponent("sessions.json")
    previous = directory.appendingPathComponent("previous.json")
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      for path in [current, previous] {
        let data: Data
        do {
          data = try read(path)
        } catch CocoaError.fileReadNoSuchFile {
          continue
        } catch {
          // A locked file may be newer than the backup. Retry the same path
          // once, then block writes, even if it disappeared on the retry.
          data = try read(path)
        }
        guard Self.valid(data) else {
          readOnly = true
          continue
        }
        initial = data
        readOnly = false
        rotated = path == previous
        break
      }
    } catch { readOnly = true }
  }

  private static func valid(_ data: Data) -> Bool {
    typealias Record = [String: Any]
    func nonempty(_ value: Any?) -> Bool {
      (value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
    }
    func integer(_ value: Any?) -> Int? {
      guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID()
      else { return nil }
      return number as? Int
    }
    // Keep pre-Studio sessions eligible even without notes, startAt or mode flags.
    func replay(_ item: Record) -> Bool {
      guard nonempty(item["id"]), let source = item["source"] as? String,
        let base = integer(item["base"]), [1, 60].contains(base), source.hasSuffix("-\(base)"),
        let at = integer(item["at"]), (1...8_640_000_000_000).contains(at),
        nonempty(item["active"]), item["tf"] is Record,
        let account = item["account"] as? Record, account["r"] is Record,
        account["trades"] is [Record], item["drawings"] is [Record]
      else { return false }
      return true
    }
    guard let json = try? JSONSerialization.jsonObject(with: data) as? Record,
      let items = json["items"] as? [Record], items.allSatisfy(replay),
      let deleted = (json["deleted"] ?? []) as? [Record],
      deleted.allSatisfy({ row in
        guard let item = row["item"] as? Record else { return false }
        return replay(item)
      }),
      let last = json["last"] as? String
    else { return false }
    if last.isEmpty { return !items.isEmpty || !deleted.isEmpty }
    return items.contains { $0["id"] as? String == last }
  }

  mutating func save(_ data: Data) throws {
    guard !readOnly, Self.valid(data) else { throw CocoaError(.fileWriteUnknown) }
    // Preserve the validated launch snapshot once. Never rotate an unreadable
    // current file onto the only healthy backup.
    if !rotated { try (initial ?? data).write(to: previous, options: .atomic) }
    try data.write(to: current, options: .atomic)
    initial = nil
    rotated = true
  }
}

@main
@MainActor
final class Replay: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSWindowDelegate {
  static func main() {
    let app = NSApplication.shared
    let delegate = Replay()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() }
  }

  let updates = MacUpdates()
  var window: NSWindow!
  var web: WKWebView!
  private var screenWindow: NSWindow?
  private var offlineRules: WKContentRuleList?
  var directory: URL!
  private var sessions: SessionStore!
  var qa = CommandLine.arguments.contains("--test")
  let fm = FileManager.default
  let resource = Bundle.main.resourceURL!.appendingPathComponent("Studio")

  func applicationDidFinishLaunching(_ note: Notification) {
    let menu = NSMenu()
    let main = NSMenu(title: "Toptick")
    main.addItem(withTitle: "About Toptick", action: #selector(about), keyEquivalent: "")
    let probe = qa && CommandLine.arguments.contains("--update-test")
    if !qa || probe { updates.install(in: main, probe: probe) }
    if probe { return }
    main.addItem(withTitle: "Market Data Updates…", action: #selector(dataUpdates), keyEquivalent: "")
    main.addItem(.separator())
    main.addItem(
      withTitle: "Hide Toptick", action: #selector(NSApp.hide(_:)), keyEquivalent: "h")
    main.addItem(
      withTitle: "Quit Toptick", action: #selector(NSApp.terminate(_:)), keyEquivalent: "q")
    let top = NSMenuItem()
    top.submenu = main
    menu.addItem(top)
    let edit = NSMenu(title: "Edit")
    for (name, key, sel) in [
      ("Cut", "x", "cut:"), ("Copy", "c", "copy:"), ("Paste", "v", "paste:"),
      ("Select All", "a", "selectAll:"),
    ] {
      edit.addItem(withTitle: name, action: NSSelectorFromString(sel), keyEquivalent: key)
    }
    let item = NSMenuItem()
    item.submenu = edit
    menu.addItem(item)
    let view = NSMenu(title: "Window")
    view.addItem(
      withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    view.addItem(
      withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    let fs = view.addItem(
      withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)),
      keyEquivalent: "f")
    fs.keyEquivalentModifierMask = [.control, .command]
    let viewItem = NSMenuItem()
    viewItem.submenu = view
    menu.addItem(viewItem)
    NSApp.mainMenu = menu
    let root = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    // Personal profiles stay separate from installations with embedded history.
    let tickTest = qa && CommandLine.arguments.contains("--ticks-test")
    let folder = tickTest ? "Micro Replay Tick QA" : (qa ? "Micro Replay QA" : "Toptick Personal")
    directory = root.appendingPathComponent(folder, isDirectory: true)
    sessions = SessionStore(directory)
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.preferences.javaScriptCanOpenWindowsAutomatically = qa
    if qa { config.preferences.inactiveSchedulingPolicy = .none }
    let controller = config.userContentController
    if !qa {
      controller.addScriptMessageHandler(updates, contentWorld: .page, name: "appUpdates")
    }
    let weeklyTest = qa && CommandLine.arguments.contains("--weekly-test")
    if !qa || tickTest {
      controller.addScriptMessageHandler(
        LSETickBridge(directory: directory, qa: qa), contentWorld: .page, name: "lseTicks")
    }
    if !qa || weeklyTest || tickTest {
      controller.addScriptMessageHandler(
        WeeklyBridge(directory: directory, qa: qa), contentWorld: .page, name: "weekly")
    }
    controller.add(self, name: "storage")
    controller.add(self, name: "studio")
    controller.addScriptMessageHandler(
      TapeReader(resource.appendingPathComponent("History"), profile: directory), contentWorld: .page, name: "history")
    controller.addScriptMessageHandler(PineRunner(), contentWorld: .page, name: "pine")
    controller.addScriptMessageHandler(TradeFiles(directory), contentWorld: .page, name: "tradeFiles")
    let videoTest = qa && CommandLine.arguments.contains("--video-test")
    controller.addScriptMessageHandler(
      TradeMovie(testFolder: videoTest ? directory : nil), contentWorld: .page, name: "tradeMovie")
    controller.add(self, name: "diagnostic")
    var boot = """
      window.addEventListener('error',e=>webkit.messageHandlers.diagnostic.postMessage('Error: '+e.message+' '+e.lineno+':'+e.colno));
      window.addEventListener('unhandledrejection',e=>webkit.messageHandlers.diagnostic.postMessage('Error: '+String(e.reason)));
      """
    if let data = sessions.initial {
      boot +=
        "window.sessionsReadOnly=true;window.localSessions=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('"
        + data.base64EncodedString() + "'),c=>c.charCodeAt(0))));window.sessionsReadOnly=false;"
    } else if sessions.readOnly {
      boot += "window.sessionsReadOnly=true;"
    }
    if qa {
      if CommandLine.arguments.contains("--structure-test") { boot += "window.structureCheck = true;" }
      if CommandLine.arguments.contains("--indicators-test") { boot += "window.indicatorsCheck = true;" }
      if CommandLine.arguments.contains("--range-test") { boot += "window.rangeCheck = true;" }
      if CommandLine.arguments.contains("--journal-test") { boot += "window.journalCheck = true;" }
      if videoTest { boot += "window.videoCheck = true;" }
      if tickTest { boot += "window.lseTest = true;" }
      if weeklyTest { boot += "window.weeklyCheck = true;" }
      if CommandLine.arguments.contains("--desk-test") { boot += "window.deskCheck = true;" }
      if CommandLine.arguments.contains("--markets") { boot += "window.marketsCheck = true;" }
      if CommandLine.arguments.contains("--frames") { boot += "window.yearlyCheck = true;" }
      if CommandLine.arguments.contains("--pine-test") { boot += "window.pineCheck = true;" }
      // Headless WebKit has no display link when the Mac is locked.
      boot += """
        const frames=new Map();let ticket=0
        window.requestAnimationFrame=fn=>{frames.set(++ticket,fn);return ticket}
        window.cancelAnimationFrame=key=>frames.delete(key)
        window.paintTestFrame=()=>{const jobs=Array.from(frames.values());frames.clear();for(const fn of jobs)fn(performance.now())}
        """
    }
    controller.addUserScript(
      WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    if qa {
      let test = try! String(
        contentsOf: Bundle.main.resourceURL!.appendingPathComponent("verify.js"), encoding: .utf8)
      controller.addUserScript(
        WKUserScript(source: test, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }
    let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let frame =
      qa
      ? NSRect(
        x: 0, y: 0, width: CommandLine.arguments.contains("--wide") ? 2343 : 1380,
        height: CommandLine.arguments.contains("--wide") ? 1160 : 800)
      : visible.insetBy(dx: 12, dy: 14)
    window = NSWindow(
      contentRect: frame, styleMask: [.titled, .resizable, .closable, .miniaturizable],
      backing: .buffered, defer: false)
    window.delegate = self
    window.title = "Toptick  ·  Futures replay by Plamen"
    window.minSize = NSSize(width: 930, height: 590)
    window.appearance = NSAppearance(named: .darkAqua)
    window.backgroundColor = NSColor(calibratedWhite: 0.065, alpha: 1)
    web = WKWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: config)
    if !qa { updates.primary = web }
    web.navigationDelegate = self
    web.uiDelegate = self
    web.underPageBackgroundColor = window.backgroundColor
    window.contentView = web
    window.center()
    if !qa {
      window.setFrameAutosaveName("StudioFrame")
      window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
    } else {
      window.orderBack(nil)
      Timer.scheduledTimer(withTimeInterval: 0.035, repeats: true) { [weak self] _ in
        DispatchQueue.main.async { self?.web.evaluateJavaScript("window.paintTestFrame?.()") }
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 165) { exit(3) }
    }
    // macOS WebKit requires the client entitlement to launch even for file URLs.
    // Chart scripts stay offline. Only the native weekly importer can fetch data.
    let rules = #"[{"trigger":{"url-filter":"^[hw][a-z]+://"},"action":{"type":"block"}}]"#
    WKContentRuleListStore.default().compileContentRuleList(
      forIdentifier: "LocalStudio", encodedContentRuleList: rules
    ) { [self] list, error in
      guard let list = list else {
        if qa {
          print("FAIL rules", String(describing: error))
          exit(2)
        }
        let alert = NSAlert()
        alert.messageText = "Offline protection could not start"
        alert.informativeText = error?.localizedDescription ?? "The chart was not loaded."
        alert.runModal()
        NSApp.terminate(nil)
        return
      }
      offlineRules = list
      controller.add(list)
      web.loadFileURL(resource.appendingPathComponent("index.html"), allowingReadAccessTo: resource)
    }
  }

  // The secondary chart shares the opener's replay. Its blank document
  // has no injected startup scripts, storage handlers or independent clock.
  func webView(
    _ view: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for action: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    guard view === web, action.sourceFrame.isMainFrame, action.targetFrame == nil,
      action.request.url?.absoluteString == "about:blank",
      screenWindow == nil, let offlineRules else { return nil }
    let controller = WKUserContentController()
    controller.add(offlineRules)
    configuration.userContentController = controller
    let other = NSScreen.screens.first { $0 != window.screen }
    let rect = other?.visibleFrame.insetBy(dx: 20, dy: 35)
      ?? window.frame.insetBy(dx: window.frame.width * 0.1, dy: window.frame.height * 0.12)
    let secondary = NSWindow(contentRect: rect,
      styleMask: [.titled, .resizable, .closable, .miniaturizable], backing: .buffered, defer: false)
    secondary.isReleasedWhenClosed = false
    secondary.title = "Toptick  ·  Synced chart"
    secondary.appearance = window.appearance
    secondary.backgroundColor = window.backgroundColor
    secondary.minSize = NSSize(width: 560, height: 360)
    secondary.delegate = self
    let chart = WKWebView(frame: NSRect(origin: .zero, size: rect.size), configuration: configuration)
    chart.uiDelegate = self
    chart.navigationDelegate = self
    chart.underPageBackgroundColor = window.backgroundColor
    secondary.contentView = chart
    screenWindow = secondary
    if qa { secondary.orderBack(nil) } else { secondary.makeKeyAndOrderFront(nil) }
    return chart
  }
  func webViewDidClose(_ view: WKWebView) {
    if view === screenWindow?.contentView { screenWindow?.close() }
  }
  func windowWillClose(_ notification: Notification) {
    guard let closing = notification.object as? NSWindow else { return }
    if closing === window { screenWindow?.close() }
    if closing === screenWindow {
      screenWindow = nil
      web.evaluateJavaScript("window.syncedScreenClosed?.()")
    }
  }

  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
  ) {
    guard webView === web, frame.isMainFrame else { completionHandler(nil); return }
    let panel = NSOpenPanel()
    panel.canChooseDirectories = false
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.allowedContentTypes = [.commaSeparatedText, .tabSeparatedText, .json, .plainText, .image, .movie, .audio]
    if let pine = UTType(filenameExtension: "pine") { panel.allowedContentTypes.append(pine) }
    panel.beginSheetModal(for: window) { answer in
      completionHandler(answer == .OK ? panel.urls : nil)
    }
  }

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.webView === web, message.frameInfo.isMainFrame, let raw = message.body as? String else { return }
    if message.name == "studio" {
      if raw == "focusMain" && !qa {
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        web.window?.makeFirstResponder(web)
      }
      if raw == "chartProvider" && !qa, let url = URL(string:"https://www.tradingview.com/") {
        NSWorkspace.shared.open(url)
      }
      if raw == "showSource" && !qa,
        let url = Bundle.main.url(forResource: "Toptick-source", withExtension: "zip") {
        NSWorkspace.shared.activateFileViewerSelecting([url])
      }
      if raw == "openLicenses" && !qa,
        let url = Bundle.main.url(forResource:"LICENSES",withExtension:"txt",subdirectory:"Studio") {
        NSWorkspace.shared.open(url)
      }
      if raw == "popularIndicators" && !qa,
        let url = URL(string: "https://www.tradingview.com/scripts/?script_type=indicators") {
        NSWorkspace.shared.open(url)
      }
      if raw == "fullscreen" { window.toggleFullScreen(nil) }
      if raw.range(of: #"^price:[0-9]{1,8}\.[0-9]{2,5}$"#, options: .regularExpression) != nil,
        let price = Double(raw.dropFirst(6)),
        price.isFinite, price > 0, price < 100_000_000
      {
        NSPasteboard.general.clearContents()
        if NSPasteboard.general.setString(String(raw.dropFirst(6)), forType: .string) {
          web.evaluateJavaScript("window.priceCopied?.()")
        }
      }
      if raw == "capture" {
        web.takeSnapshot(with: nil) { image, error in
          guard let image = image else { return }
          NSPasteboard.general.clearContents()
          NSPasteboard.general.writeObjects([image])
          self.web.evaluateJavaScript("window.snapshotCopied?.()")
        }
      }
      return
    }
    if message.name == "diagnostic" {
      if qa {
        print(raw)
        fflush(stdout)
      }
      if qa && raw.hasPrefix("delay-"), let ms = Int(raw.dropFirst(6)) {
        DispatchQueue.main.asyncAfter(deadline: .now() + Double(ms) / 1000.0) {
          self.web.evaluateJavaScript("window.resumeTest?.()")
        }
        return
      }
      if qa && raw.hasPrefix("snapshot-") {
        let name = String(raw.dropFirst(9)).filter { $0.isLetter }
        let target = raw.hasPrefix("snapshot-synced") ? (screenWindow?.contentView as? WKWebView) : web
        target?.takeSnapshot(with: nil) { image, error in
          if let image = image, let tiff = image.tiffRepresentation,
            let buffer = NSBitmapImageRep(data: tiff),
            let png = buffer.representation(using: .png, properties: [:])
          {
            try? png.write(to: self.directory.appendingPathComponent(name + ".png"))
          }
        }
      }
      if qa && (raw == "PASS" || raw.hasPrefix("FAIL") || raw.hasPrefix("Error:")) {
        exit(raw == "PASS" ? 0 : 1)
      }
      return
    }
    do {
      try sessions.save(Data(raw.utf8))
    } catch { web.evaluateJavaScript("window.saveError()") }
  }

  func webView(
    _ view: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    let allowed = (action.request.url?.absoluteString == "about:blank"
      && ((view === web && action.targetFrame == nil) || view === screenWindow?.contentView))
      || (view === web && action.request.url?.isFileURL == true
      && action.request.url?.standardizedFileURL.path
        == resource.appendingPathComponent("index.html").standardizedFileURL.path)
    if qa {
      print("navigation", allowed, action.request.url?.path ?? "")
      fflush(stdout)
    }
    decisionHandler(allowed ? .allow : .cancel)
  }
  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
    if !qa && view === web {
      updates.display = { [weak view] status in
        guard let data = try? JSONSerialization.data(withJSONObject: status),
              let json = String(data: data, encoding: .utf8) else { return }
        view?.evaluateJavaScript("window.showAppUpdate?.(\(json))")
      }
    }
    if qa {
      print("loaded")
      fflush(stdout)
    }
  }
  func webView(
    _ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    if qa {
      print("load failure", error)
      fflush(stdout)
    }
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
  @objc func dataUpdates() {
    web.evaluateJavaScript("window.marketUpdates?.()")
  }
  @objc func about() {
    let text =
      (try? String(contentsOf: resource.appendingPathComponent("LICENSES.txt"), encoding: .utf8))
      ?? ""
    NSApp.orderFrontStandardAboutPanel(options: [.credits: NSAttributedString(string: text)])
  }
}
