import Foundation
import JavaScriptCore

// Standalone helper. No Swift objects, native methods, WebKit, or file APIs
// are exported to the script VM. It only receives one study's revealed bars.
@main
struct PineWorker {
  static func main() throws {
    let runtimeURL = URL(fileURLWithPath: CommandLine.arguments[0])
      .deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Resources/Studio/pine-runtime.js")
    let runtime = try String(contentsOf: runtimeURL, encoding: .utf8)
    guard let vm = JSContext() else { exit(70) }
    vm.evaluateScript(runtime)
    guard vm.exception == nil, let run = vm.objectForKeyedSubscript("runStudy"), !run.isUndefined
    else {
      exit(71)
    }
    let watch = DispatchSource.makeTimerSource(queue: .global(qos: .userInitiated))
    watch.schedule(deadline: .now(), repeating: .milliseconds(50))
    watch.setEventHandler {
      var usage = rusage()
      if getrusage(RUSAGE_SELF, &usage) == 0 && usage.ru_maxrss > 384 * 1024 * 1024 {
        _exit(72)
      }
    }
    watch.resume()
    while let line = readLine() {
      autoreleasepool {
        guard line.utf8.count <= 1_500_000 else { exit(73) }
        // The bundled runtime has no asynchronous I/O. JSCore drains its
        // promise jobs on return from the outermost call.
        vm.setObject(NSNull(), forKeyedSubscript: "studyReply" as NSString)
        run.call(withArguments: [line])
        guard vm.exception == nil,
          let result = vm.objectForKeyedSubscript("studyReply"), result.isString,
          let json = result.toString(), json.utf8.count <= 4_000_000
        else { exit(74) }
        print(json)
        fflush(stdout)
      }
    }
  }
}
