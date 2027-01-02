import Foundation
import WebKit

/// Owns the pipes for one study. All pipe operations are serialized on its
/// own queue, so a busy script cannot stall replay or another indicator.
private final class StudyPipe: @unchecked Sendable {
  private let io = DispatchQueue(label: "local.plamen.MicroReplay.Pine", qos: .userInitiated)
  private var worker: Process?
  private var input: FileHandle?
  private var output: FileHandle?
  private let executable: URL

  init(_ executable: URL) { self.executable = executable }

  private func launch() throws {
    let child = Process()
    let request = Pipe()
    let response = Pipe()
    child.executableURL = executable
    child.standardInput = request
    child.standardOutput = response
    child.standardError = FileHandle.nullDevice
    try child.run()
    worker = child
    input = request.fileHandleForWriting
    output = response.fileHandleForReading
    _ = fcntl(request.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
  }

  private func finish() {
    try? input?.close()
    try? output?.close()
    if let child = worker, child.isRunning { child.terminate() }
    worker = nil
    input = nil
    output = nil
  }

  func close() { io.async { self.finish() } }

  func evaluate(_ request: String, reply: @escaping (Any?, String?) -> Void) {
    io.async { [self] in
      do {
        if worker == nil { try launch() }
        guard let child = worker, let input, let output else { throw CocoaError(.fileReadUnknown) }
        let timer = DispatchSource.makeTimerSource(queue: .global(qos: .userInitiated))
        timer.schedule(deadline: .now() + .seconds(5))
        timer.setEventHandler {
          if child.isRunning { child.terminate() }
        }
        timer.resume()
        defer { timer.cancel() }
        try input.write(contentsOf: Data((request + "\n").utf8))
        var bytes = Data()
        while bytes.last != 10 {
          // A framed pipe stays open between ticks. read(upToCount:) can
          // wait for the full count or EOF, even for a short response.
          let part = output.availableData
          guard !part.isEmpty, bytes.count + part.count <= 4_000_001
          else { throw CocoaError(.fileReadCorruptFile) }
          bytes.append(part)
        }
        let response = String(decoding: bytes, as: UTF8.self)
        DispatchQueue.main.async { reply(response, nil) }
      } catch {
        finish()
        DispatchQueue.main.async {
          reply(
            nil,
            "The indicator stopped or exceeded the time or memory limit. Simplify the script and try again."
          )
        }
      }
    }
  }
}

@MainActor
final class PineRunner: NSObject, WKScriptMessageHandlerWithReply {
  private var workers: [String: StudyPipe] = [:]
  private let executable = Bundle.main.bundleURL.appendingPathComponent(
    "Contents/Helpers/PineWorker")

  func userContentController(
    _ content: WKUserContentController,
    didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void
  ) {
    guard message.frameInfo.isMainFrame, let arg = message.body as? [String: Any],
      let id = arg["id"] as? String, UUID(uuidString: id) != nil
    else {
      replyHandler(nil, "Invalid study.")
      return
    }
    if arg["close"] as? Bool == true {
      workers.removeValue(forKey: id)?.close()
      replyHandler(true, nil)
      return
    }
    guard let request = arg["request"] as? String, request.utf8.count <= 1_500_000,
      !request.utf8.contains(10), !request.utf8.contains(13),
      workers[id] != nil || workers.count < 9
    else {
      replyHandler(nil, "Too many active studies or too much data.")
      return
    }
    let worker = workers[id] ?? StudyPipe(executable)
    workers[id] = worker
    worker.evaluate(request, reply: replyHandler)
  }
}
