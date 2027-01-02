import Foundation
import JavaScriptCore
import CryptoKit

enum PersonalCalendar {
  enum Problem: Error { case invalid }

  // This context has neither a native bridge nor a network or filesystem API.
  // Its only program is the parser from the signed bundle shared with Windows.
  private static func context(_ script: URL) throws -> JSContext {
    guard let js = JSContext() else { throw Problem.invalid }
    js.evaluateScript(try String(contentsOf: script, encoding: .utf8))
    guard js.exception == nil else { throw Problem.invalid }
    return js
  }

  static func parse(_ body: Data, now: Date, script: URL) throws -> [[String:Any]] {
    let js = try context(script)
    guard let csv = String(data:body,encoding:.utf8),
          let result = js.objectForKeyedSubscript("parseCalendar")?.call(withArguments:[csv,Int(now.timeIntervalSince1970)]),
          js.exception == nil, result.isArray, let events = result.toArray() as? [[String:Any]]
    else { throw Problem.invalid }
    return events
  }

  private final class Direct: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
      willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
      completionHandler: @escaping @Sendable (URLRequest?) -> Void) { completionHandler(nil) }
  }

  private static func endpoint(_ script: URL, now: Date) throws -> URL {
    let js = try context(script)
    guard let text = js.objectForKeyedSubscript("calendarURL")?.call(withArguments:[Int(now.timeIntervalSince1970)])?.toString(),
          js.exception == nil, text.hasPrefix("https://download.londonstrategicedge.com/v3/reference/export?"),
          let url = URL(string:text) else { throw Problem.invalid }
    return url
  }
  static func events(now: Date, key: String) async throws -> [[String:Any]] {
    guard let script = Bundle.main.url(forResource:"calendar",withExtension:"cjs") else { throw Problem.invalid }
    return try await download(now:now,key:key,script:script,configuration:.ephemeral)
  }
  static func download(now: Date, key: String, script: URL, configuration:URLSessionConfiguration) async throws -> [[String:Any]] {
    guard (1...2048).contains(key.utf8.count), key.utf8.allSatisfy({ (33...126).contains($0) }) else { throw Problem.invalid }
    let url = try endpoint(script,now:now)
    configuration.httpCookieStorage = nil
    configuration.urlCredentialStorage = nil
    configuration.urlCache = nil
    configuration.timeoutIntervalForResource = 90
    let session = URLSession(configuration:configuration,delegate:Direct(),delegateQueue:nil)
    defer { session.invalidateAndCancel() }
    var request = URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:45)
    request.httpShouldHandleCookies = false
    request.setValue(key,forHTTPHeaderField:"X-API-Key")
    request.setValue("identity",forHTTPHeaderField:"Accept-Encoding")
    request.setValue("text/csv",forHTTPHeaderField:"Accept")
    let (bytes, response) = try await session.bytes(for:request)
    if let reply = response as? HTTPURLResponse {
      let after = reply.value(forHTTPHeaderField:"Retry-After")
      switch reply.statusCode {
      case 401: throw LSEFailure.key
      case 403: throw LSEFailure.access
      case 429, 503:
        throw LSEFailure.limited(min(max(1, Int(after ?? "") ?? 3600),604800))
      default: break
      }
    }
    let limit = 33554432
    guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url == url,
          http.value(forHTTPHeaderField:"Content-Range") == nil, http.expectedContentLength <= limit,
          ["text/csv","application/csv","application/octet-stream"].contains(http.mimeType ?? "")
    else { throw Problem.invalid }
    var data = Data()
    for try await byte in bytes {
      guard data.count < limit else { throw Problem.invalid }
      data.append(byte)
    }
    guard http.expectedContentLength < 0 || data.count == http.expectedContentLength else { throw Problem.invalid }
    if let digest = http.value(forHTTPHeaderField:"x-checksum-sha256"),
       SHA256.hash(data:data).map({String(format:"%02x",$0)}).joined() != digest.lowercased() { throw Problem.invalid }
    if let rows = http.value(forHTTPHeaderField:"x-export-rows") {
      let count = data.reduce(0) { $0 + ($1 == 10 ? 1 : 0) } - (data.last == 10 ? 1 : 0)
      guard Int(rows) == count else { throw Problem.invalid }
    }
    return try parse(data,now:now,script:script)
  }
}
