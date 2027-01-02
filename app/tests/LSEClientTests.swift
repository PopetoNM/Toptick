import Foundation

private let testKey = "mock-LSE-header-12345"
private let start = 1_792_589_657
private let end = start + 60
private let preview = """
  {"market":"futures","symbol":"NASDAQ100","timeframe":"tick","data":"candles","adjusted":false,
   "columns":["time","price","size","kind"],"message":null,"rows":[
     {"time":"2026-10-21 13:34:17.213383276","price":20870.25,"size":2,"kind":"trade"},
     {"time":"2026-10-21T13:35:16.999999999Z","price":20870.5,"size":1,"kind":"trade"}]}
  """
private let csv = "\"time\",\"price\",\"size\",\"kind\"\r\n" +
  "\"2026-10-21 13:34:17.213383276\",20870.25,2,\"trade\"\r\n" +
  "\"2026-10-21 13:35:16.999999999\",20870.5,1,\"trade\""
private let exportHeaders = [
  "Content-Type": "text/csv; charset=utf-8", "Content-Length": "131",
  "X-Export-Rows": "2", "X-Lse3-Adjusted": "0",
  "X-Checksum-Sha256": "fe50dc5e80a0dc45f621f37f4d7cf2705b459c74580e8f0809cd10fcd0d6f35d",
]

private func check(_ condition: Bool, _ label: String, line: Int = #line) {
  if !condition { fatalError("LSEClientTests.swift:\(line) \(label)") }
}

private struct Reply: Sendable {
  let endpoint: String
  let body: Data
  let status: Int
  let headers: [String: String]
  let disconnect: Bool

  init(_ endpoint: String, _ body: String, status: Int = 200, headers: [String: String] = [:],
    disconnect: Bool = false) {
    self.endpoint = endpoint
    self.body = Data(body.utf8)
    self.status = status
    self.headers = headers
    self.disconnect = disconnect
  }
}

private let estimate = Reply("estimate", #"{"rows":2,"estimated_bytes":150,"ceiling_bytes":512,"message":null}"#)
private let export = Reply("export", csv, headers: exportHeaders)

// Each test installs one script. An unexpected retry or redirect fails before
// the request could leave the process, even if its destination has changed.
private final class Script: @unchecked Sendable {
  private let lock = NSLock()
  private var replies = [Reply]()

  func install(_ responses: [Reply]) {
    lock.withLock {
      check(replies.isEmpty, "previous script incomplete")
      replies = responses
    }
  }

  func next() -> Reply {
    lock.withLock {
      check(!replies.isEmpty, "unexpected request")
      return replies.removeFirst()
    }
  }
}

private final class Mock: URLProtocol, @unchecked Sendable {
  static let script = Script()

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}

  override func startLoading() {
    let reply = Self.script.next()
    let url = request.url!
    check(url.scheme == "https" && url.host == "download.londonstrategicedge.com" && url.port == nil,
      "wrong origin")
    check(url.user == nil && url.password == nil && url.fragment == nil && !url.absoluteString.contains(testKey),
      "credential in URL")
    check(request.httpMethod == "GET" && request.httpBody == nil && request.httpBodyStream == nil, "bodyless GET")
    check(request.value(forHTTPHeaderField: "X-API-Key") == testKey, "missing API key")
    check(request.value(forHTTPHeaderField: "Accept-Encoding") == "identity", "exact byte representation")
    check(!request.httpShouldHandleCookies && request.value(forHTTPHeaderField: "Cookie") == nil, "cookie")
    check(request.timeoutInterval > 0 && request.timeoutInterval < 180, "request timeout")
    check(url.path == "/v3/" + reply.endpoint, "endpoint or request order")
    var expected = ["market": "futures", "symbol": "NASDAQ100", "data": "candles", "timeframe": "tick",
      "adjusted": "0", "format": "csv"]
    if reply.endpoint == "usage" { expected = [:] } else if reply.endpoint != "preview" {
      expected["from"] = "2026-10-21T13:34:17Z"
      expected["to"] = "2026-10-21T13:35:17Z"
    }
    let query = URLComponents(url: url, resolvingAgainstBaseURL: false)!.queryItems ?? []
    check(query.count == expected.count, "unexpected parameters")
    for item in query {
      check(expected.removeValue(forKey: item.name) == item.value, "wrong or duplicate parameter")
    }
    check(expected.isEmpty, "missing parameter")

    let response = HTTPURLResponse(url: url, statusCode: reply.status, httpVersion: "HTTP/1.1",
      headerFields: reply.headers)!
    if let location = reply.headers["Location"] {
      var redirected = request
      redirected.url = URL(string: location)!
      client!.urlProtocol(self, wasRedirectedTo: redirected, redirectResponse: response)
      return
    }
    client!.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    let split = reply.body.count / 2
    client!.urlProtocol(self, didLoad: reply.body.prefix(split))
    if reply.disconnect {
      let error = NSError(domain: testKey, code: 1, userInfo: [NSLocalizedDescriptionKey: testKey])
      client!.urlProtocol(self, didFailWithError: error)
      return
    }
    client!.urlProtocol(self, didLoad: reply.body.suffix(from: split))
    client!.urlProtocolDidFinishLoading(self)
  }
}

@main
struct LSEClientTests {
  static func main() async throws {
    let config = LSEClient.configuration()
    check(config.urlCache == nil && config.urlCredentialStorage == nil && config.httpCookieStorage == nil
      && !config.httpShouldSetCookies && config.timeoutIntervalForResource <= 180, "private session")
    let client = LSEClient(key: testKey)
    var description = ""
    dump(client, to: &description)
    check(!"\(client) \(String(reflecting: client)) \(description)".contains(testKey), "key in diagnostic")

    timestamps()
    try await given([Reply("usage", #"{"markets":["futures"]}"#)]).checkFutures()
    await expect(.access, [Reply("usage", #"{"markets":["forex"]}"#)])
    await expect(.key, [Reply("usage", "{}", status: 401)])
    await expect(.invalid, [Reply("usage", "{}")])
    try await previews()
    try await downloads()
    await failures()
    Mock.script.install([])
    print("LSEClient offline tests passed.")
  }

  private static func given(_ replies: [Reply], key: String = testKey) -> LSEClient {
    Mock.script.install(replies)
    return LSEClient(key: key, protocolClass: Mock.self)
  }

  private static func expect(_ failure: LSEFailure, _ replies: [Reply], key: String = testKey,
    line: Int = #line) async {
    let client = given(replies, key: key)
    do {
      if replies.first?.endpoint == "usage" {
        try await client.checkFutures()
      } else if let first = replies.first, first.endpoint != "preview" {
        _ = try await client.ticks(from: start, to: end)
      } else {
        _ = try await client.latest()
      }
      fatalError("LSEClientTests.swift:\(line) expected \(failure)")
    } catch {
      check(error as? LSEFailure == failure, "wrong or unsanitized failure, expected \(failure)", line: line)
      check(!"\(error) \(String(reflecting: error)) \(error.localizedDescription)".contains(testKey),
        "key in error", line: line)
    }
  }

  private static func timestamps() {
    for (text, seconds, nanos) in [
      ("1970-01-01", 0, 0), ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
      ("2000-02-29", 951_782_400, 0), ("2026-10-21", start - 48_857, 0),
      ("2026-10-21 13:34:17.213383276", start, 213_383_276),
      ("2026-10-21T13:34:17", start, 0), ("2026-10-21 13:34:17Z", start, 0),
      ("2026-10-21T13:34:17.000000001Z", start, 1),
      ("2026-10-21 13:34:17.1Z", start, 100_000_000), ("2026-10-21T13:34:17.0012", start, 1_200_000),
    ] {
      let value = LSEClient.timestamp(text)
      check(value?.seconds == seconds && value?.nanoseconds == nanos, "timestamp \(text)")
    }
    for text in ["", "1900-02-29", "2026-02-29", "2026-04-31", "2026-00-01", "2026-13-01", "0000-01-01",
      "2026-01-00", "2026-01-02T13:35", "2026-10-21 24:00:00", "2026-10-21 13:60:00",
      "2026-10-21 13:34:60", "2026-10-21 13:34:1Z", "2026-10-21 13:34:17.",
      "2026-10-21 13:34:17.Z", "2026-10-21 13:34:17.1234567890", "2026-10-21T13:34:17.12X",
      "2026-10-21T13:34:17+03:00", "2026-10-21T13:34:17ZZ", "2026-10-21 13:34:17Z\n"] {
      check(LSEClient.timestamp(text) == nil, "accepted malformed timestamp \(text)")
    }
  }

  private static func previews() async throws {
    check(try await given([Reply("preview", preview)]).latest() == end - 1, "latest UTC second")
    let normalized = preview.replacingOccurrences(of: "candles", with: "tick")
    check(try await given([Reply("preview", normalized)]).latest() == end - 1, "live Global Markets tick preview")
    await expect(.invalid, [Reply("preview", normalized.replacingOccurrences(of: "trade", with: "quote"))])
    for (old, new) in [
      ("futures", "cme"), ("NASDAQ100", "NQ"), ("candles", "quotes"), ("tick", "1m"),
      ("false", "true"), ("20870.25", "0"), ("trade", "quote"), ("13:35:16", "13:35:60"), ("13:34:17", "bad"),
    ] {
      await expect(.invalid, [Reply("preview", preview.replacingOccurrences(of: old, with: new))])
    }
    let empty = String(preview[..<preview.range(of: #""rows":["#)!.upperBound]) + "]}"
    await expect(.unavailable, [Reply("preview", empty)])
    await expect(.invalid, [Reply("preview", "not JSON " + testKey)])
  }

  private static func downloads() async throws {
    let result = try await given([estimate, export]).ticks(from: start, to: end)
    check(result.rows == 2 && result.csv == Data(csv.utf8), "complete, unchanged CSV")
    let lf = csv.replacingOccurrences(of: "\r\n", with: "\n") + "\n"
    var headers = exportHeaders
    headers["Content-Length"] = "130"
    headers["X-Checksum-Sha256"] = "43079fe5d75800d61eaee19a9cd95edf01d888719ed435ae2060be7f8bbcfc7d".uppercased()
    let second = try await given([estimate, Reply("export", lf, headers: headers)]).ticks(from: start, to: end)
    check(second.rows == 2 && second.csv == Data(lf.utf8), "LF terminator, uppercase digest")
    let none = Reply("estimate", """
      {"rows":0,"estimated_bytes":0,"ceiling_bytes":0,"message":"No stored data for this selection: weekend."}
      """)
    let closed = Reply("estimate", #"{"code":"date-not-trading","message":"No session"}"#, status: 404)
    let absent = #"{"code":"data-unavailable","message":"No stored data for this selection: no trades."}"#
    for reply in [none, closed, Reply("estimate", absent, status: 404)] {
      let empty = try await given([reply]).ticks(from: start, to: end)
      check(empty.rows == 0 && empty.csv.isEmpty, "confirmed empty selection")
    }
    await expect(.unavailable, [estimate, Reply("export", absent, status: 404)])
    for body in [#"{"code":"symbol-unknown"}"#, #"{"code":"data-unavailable","message":"Wrong feed"}"#,
      #"{"code":"date-not-trading","rows":1}"#] {
      await expect(.unavailable, [Reply("estimate", body, status: 404)])
    }
    for body in [
      #"{"rows":0}"#, #"{"rows":-1}"#, #"{"rows":false}"#, #"{"rows":0,"code":"server-error"}"#,
      #"{"rows":0,"estimated_bytes":0,"ceiling_bytes":0,"message":"No access"}"#,
      #"{"rows":0,"estimated_bytes":1,"ceiling_bytes":0,"message":"No stored data for this selection"}"#,
      #"{"rows":2,"error":"failed"}"#, #"{"rows":null}"#, #"{"rows":2,"message":"No stored data for this selection"}"#,
    ] {
      await expect(.invalid, [Reply("estimate", body)])
    }
    await expect(.access, [Reply("estimate", #"{"rows":0,"download":{"status":403}}"#)])
    await expect(.tooWide, [Reply("estimate", #"{"rows":2500001}"#)])
    await expect(.tooWide, [Reply("estimate", #"{"rows":2,"estimated_bytes":268435457}"#)])
    for (name, value) in [("X-Export-Rows", "1"), ("X-Checksum-Sha256", String(repeating: "0", count: 64)),
      ("X-Lse3-Adjusted", "1"), ("Content-Length", "130"), ("Content-Range", "bytes 0-130/512")] {
      var headers = exportHeaders
      headers[name] = value
      await expect(.invalid, [estimate, Reply("export", csv, headers: headers)])
      if name != "Content-Range" {
        headers[name] = nil
        await expect(.invalid, [estimate, Reply("export", csv, headers: headers)])
      }
    }
    var wrong = exportHeaders
    wrong["X-Export-Rows"] = "3"
    await expect(.invalid, [Reply("estimate", #"{"rows":3}"#), Reply("export", csv, headers: wrong)])
    await expect(.invalid, [estimate, Reply("export", csv, status: 206, headers: exportHeaders)])
    var json = exportHeaders
    json["Content-Type"] = "application/json"
    await expect(.invalid, [estimate, Reply("export", csv, headers: json)])
    await expect(.invalid, [estimate, Reply("export", String(csv.dropLast()), headers: exportHeaders)])
    await expect(.unavailable, [estimate, Reply("export", csv, headers: exportHeaders, disconnect: true)])
    await expect(.tooWide, [estimate, Reply("export", "", headers: ["Content-Length": "268435457"])])
    await expect(.unavailable, [estimate, Reply("export", #"{"code":"data-unavailable"}"#, status: 404)])
  }

  private static func failures() async {
    for key in ["", " ", testKey + "\r\nInjected: true"] { await expect(.key, [], key: key) }
    let client = given([])
    for (from, to) in [(0, 0), (2, 1), (Int.min, Int.max)] {
      do {
        _ = try await client.ticks(from: from, to: to)
        fatalError("invalid interval")
      } catch {
        check(error as? LSEFailure == .invalid, "invalid interval")
      }
    }
    for (status, error) in [(401, LSEFailure.key), (403, .access), (413, .tooWide), (400, .invalid),
      (404, .unavailable), (429, .limited(60)), (502, .unavailable), (503, .unavailable), (504, .unavailable)] {
      await expect(error, [Reply("preview", "{\"message\":\"\(testKey)\"}", status: status)])
    }
    await expect(.tooWide, [estimate, Reply("export", "", status: 413)])
    await expect(.limited(5), [estimate, Reply("export", "", status: 429, headers: ["retry-after": "5"])])
    await expect(.limited(18_720), [Reply("estimate", #"{"retry_after":18720}"#, status: 429)])
    await expect(.limited(20), [Reply("estimate", #"{"retry_after":20}"#, status: 429, headers: ["Retry-After": "0"])])
    await expect(.limited(30), [Reply("preview", "", status: 503, headers: ["Retry-After": "30"])])
    await expect(.invalid, [Reply("preview", String(repeating: " ", count: 524_289))])
    for location in ["https://example.invalid/elsewhere", "https://download.londonstrategicedge.com/other"] {
      await expect(.invalid, [Reply("preview", "", status: 307, headers: ["Location": location])])
    }
  }
}
