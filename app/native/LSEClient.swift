import CryptoKit
import Foundation

enum LSEFailure: Error, Equatable {
  case key, access, tooWide, limited(Int), unavailable, missing, invalid
}

struct LSEClient: Sendable, CustomReflectable {
  private let key: String
  private let protocolClass: URLProtocol.Type?

  init(key: String) {
    self.key = key
    protocolClass = nil
  }

  // Offline tests intercept the same URLSession requests made by the app.
  init(key: String, protocolClass: URLProtocol.Type) {
    self.key = key
    self.protocolClass = protocolClass
  }

  var customMirror: Mirror { Mirror(self, children: [:]) }

  private struct Preview: Decodable {
    struct Tick: Decodable {
      let time, kind: String
      let price, size: Double
    }
    let market, symbol, timeframe, data: String
    let adjusted: Bool
    let rows: [Tick]
    let code, error: String?
  }

  // Validate a candle account independently of Nasdaq tick entitlements.
  // Never send the account or usage response to the web view.
  func checkFutures() async throws {
    struct Usage: Decodable { let markets: [String]; let error, code: String? }
    let response = try await get(.usage)
    guard let usage = try? JSONDecoder().decode(Usage.self, from: response.body),
      usage.error == nil, usage.code == nil else { throw LSEFailure.invalid }
    guard usage.markets.contains("futures") else { throw LSEFailure.access }
  }

  func latest() async throws -> Int {
    let response = try await get(.preview)
    guard let preview = try? JSONDecoder().decode(Preview.self, from: response.body),
      preview.code == nil, preview.error == nil,
      preview.market == "futures", preview.symbol == "NASDAQ100",
      // The Global Markets endpoint normalizes a candles/tick request to
      // data=tick. Older previews echo the requested data=candles.
      preview.timeframe == "tick", ["tick", "candles"].contains(preview.data), !preview.adjusted
    else { throw LSEFailure.invalid }
    var latest: Int?
    for row in preview.rows {
      guard row.kind == "trade", row.price > 0, row.size > 0, row.time.utf8.count >= 19,
        let tick = Self.timestamp(row.time) else { throw LSEFailure.invalid }
      latest = max(latest ?? tick.seconds, tick.seconds)
    }
    guard let latest else { throw LSEFailure.unavailable }
    return latest
  }

  private struct Estimate: Decodable {
    struct Refusal: Decodable { let status: Int }
    let rows, estimated_bytes, ceiling_bytes: Int?
    let code, error, message: String?
    let download: Refusal?

    func count(status: Int) throws -> Int {
      if let download { throw download.status == 403 ? LSEFailure.access : LSEFailure.invalid }
      guard error == nil else { throw LSEFailure.invalid }
      let empty = message?.hasPrefix("No stored data for this selection") == true
      // Other 404s include unknown symbols and unsupported feeds. An export
      // following a positive estimate must never silently become a gap.
      if status == 404 {
        guard (rows ?? 0) == 0, (estimated_bytes ?? 0) == 0, (ceiling_bytes ?? 0) == 0,
          code == "date-not-trading" || (code == "data-unavailable" && empty)
        else { throw LSEFailure.unavailable }
        return 0
      }
      guard code == nil, let rows, rows >= 0 else { throw LSEFailure.invalid }
      if rows == 0 {
        guard estimated_bytes == 0, ceiling_bytes == 0, empty else { throw LSEFailure.invalid }
        return 0
      }
      guard !empty, (estimated_bytes ?? 1) > 0, (ceiling_bytes ?? 1) > 0 else { throw LSEFailure.invalid }
      guard rows <= 2_500_000, (estimated_bytes ?? 0) <= maxCSV else { throw LSEFailure.tooWide }
      return rows
    }
  }

  func ticks(from: Int, to: Int) async throws -> (csv: Data, rows: Int) {
    guard from >= 0, from < to, to <= 253_402_300_799 else { throw LSEFailure.invalid }
    let iso = ISO8601DateFormatter()
    let window = [
      URLQueryItem(name: "from", value: iso.string(from: Date(timeIntervalSince1970: Double(from)))),
      URLQueryItem(name: "to", value: iso.string(from: Date(timeIntervalSince1970: Double(to)))),
    ]
    let response = try await get(.estimate, window)
    guard let estimate = try? JSONDecoder().decode(Estimate.self, from: response.body)
    else { throw LSEFailure.invalid }
    let rows = try estimate.count(status: response.http.statusCode)
    if rows == 0 { return (Data(), 0) }

    return try await export(window, expected: rows)
  }

  // Candle estimates are approximate. Only the completed export gives the actual row count.
  func microCandles(symbol: String, range: Range<Int>) async throws -> (csv: Data, rows: Int) {
    guard let name = ["MNQ":"MICRONASDAQ100", "MES":"MICROSP500"][symbol],
      range.lowerBound > 0, !range.isEmpty, range.count <= 8 * 86400 else { throw LSEFailure.invalid }
    return try await candles(name: name, interval: "1s", range: range)
  }

  func minuteCandles(symbol: String, range: Range<Int>) async throws -> (csv: Data, rows: Int) {
    guard let name = ["NQ": "NASDAQ100", "ES": "SP500"][symbol],
      range.lowerBound > 0, !range.isEmpty, range.count <= 28 * 86400,
      range.lowerBound % 60 == 0, range.upperBound % 60 == 0 else { throw LSEFailure.invalid }
    return try await candles(name: name, interval: "1m", range: range)
  }

  private func candles(name: String, interval: String, range: Range<Int>) async throws -> (csv: Data, rows: Int) {
    let iso = ISO8601DateFormatter()
    let window = [
      URLQueryItem(name: "from", value: iso.string(from: Date(timeIntervalSince1970: Double(range.lowerBound)))),
      URLQueryItem(name: "to", value: iso.string(from: Date(timeIntervalSince1970: Double(range.upperBound)))),
    ]
    return try await export(window, symbol: name, timeframe: interval)
  }

  private func export(_ window: [URLQueryItem], expected: Int? = nil,
    symbol: String = "NASDAQ100", timeframe: String = "tick") async throws -> (csv: Data, rows: Int) {
    let (http, csv) = try await get(.export, window, symbol: symbol, timeframe: timeframe)
    if timeframe == "1m", let disposition = http.value(forHTTPHeaderField: "Content-Disposition") {
      let pattern = #"(?i)(?:^|;)\s*filename\s*=\s*"?\#(symbol)_(?:futures_)?1m(?:_|\.csv)"#
      guard disposition.range(of: pattern, options: .regularExpression) != nil else { throw LSEFailure.invalid }
    }
    guard let rows = Int(http.value(forHTTPHeaderField: "x-export-rows") ?? ""),
      (1...2_500_000).contains(rows), expected == nil || expected == rows else { throw LSEFailure.invalid }
    guard ["text/csv", "application/csv", "application/octet-stream"].contains(http.mimeType ?? ""),
      http.value(forHTTPHeaderField: "Content-Range") == nil,
      http.value(forHTTPHeaderField: "Content-Length") == String(csv.count),
      http.value(forHTTPHeaderField: "x-export-rows") == String(rows),
      http.value(forHTTPHeaderField: "x-lse3-adjusted") == "0",
      let checksum = http.value(forHTTPHeaderField: "x-checksum-sha256"), checksum.utf8.count == 64,
      SHA256.hash(data: csv).map({ String(format: "%02x", $0) }).joined() == checksum.lowercased(),
      Self.hasRows(csv, count: rows)
    else { throw LSEFailure.invalid }
    return (csv, rows)
  }

  // Tick fields have no embedded newlines. Count the header separately and allow
  // LF, CRLF and an unterminated final record without copying the whole CSV.
  private static func hasRows(_ csv: Data, count: Int) -> Bool {
    csv.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
      var lines = 0, start = 0
      for i in bytes.indices where bytes[i] == 10 {
        guard i > start, i > start + 1 || bytes[start] != 13 else { return false }
        lines += 1
        start = i + 1
      }
      if start < bytes.count { lines += 1 }
      return lines == count + 1
    }
  }

  // UTC Gregorian dates and DateTime64. Keep the fractional digits out of
  // Date/Double so that even the last nanosecond stays in its original second.
  static func timestamp(_ text: String) -> (seconds: Int, nanoseconds: Int)? {
    var input = text
    return input.withUTF8 { bytes in
      func number(_ start: Int, _ length: Int = 2) -> Int {
        var value = 0
        for i in start..<(start + length) {
          let digit = bytes[i] &- 48
          guard digit < 10 else { return -1 }
          value = value * 10 + Int(digit)
        }
        return value
      }
      guard bytes.count == 10 || (19...30).contains(bytes.count),
        bytes[4] == 45, bytes[7] == 45 else { return nil }
      let year = number(0, 4), month = number(5), day = number(8)
      guard year > 0, (1...12).contains(month), day > 0 else { return nil }
      let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
      let before = leap ? [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335, 366]
                        : [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365]
      guard day <= before[month] - before[month - 1] else { return nil }
      let y = year - 1
      // 719162 days precede 1970-01-01 in the proleptic Gregorian calendar.
      let days = y * 365 + y / 4 - y / 100 + y / 400 - 719_162 + before[month - 1] + day - 1
      if bytes.count == 10 { return (days * 86_400, 0) }
      guard bytes[10] == 32 || bytes[10] == 84, bytes[13] == 58, bytes[16] == 58 else { return nil }
      let hour = number(11), minute = number(14), second = number(17)
      guard (0...23).contains(hour), (0...59).contains(minute), (0...59).contains(second) else { return nil }
      let end = bytes.count - (bytes.last == 90 ? 1 : 0)
      var nanos = 0
      if end != 19 {
        guard (21...29).contains(end), bytes[19] == 46 else { return nil }
        nanos = number(20, end - 20)
        guard nanos >= 0 else { return nil }
        for _ in end..<29 { nanos *= 10 }
      }
      return (days * 86_400 + hour * 3600 + minute * 60 + second, nanos)
    }
  }
}

// MARK: - Authenticated, bounded, in-memory GETs

extension LSEClient {
  private enum Endpoint: String { case preview, estimate, export, usage }
  private typealias Reply = (http: HTTPURLResponse, body: Data)
  private static let maxJSON = 512 * 1024
  private static let maxCSV = 256 * 1024 * 1024

  static func configuration() -> URLSessionConfiguration {
    let config = URLSessionConfiguration.ephemeral
    config.httpShouldSetCookies = false
    config.httpCookieStorage = nil
    config.urlCredentialStorage = nil
    config.urlCache = nil
    config.timeoutIntervalForRequest = 45
    config.timeoutIntervalForResource = 180
    return config
  }

  private func get(_ endpoint: Endpoint, _ window: [URLQueryItem] = [], symbol: String = "NASDAQ100", timeframe: String = "tick") async throws -> Reply {
    guard !key.isEmpty, key.utf8.allSatisfy({ (33...126).contains($0) }) else { throw LSEFailure.key }
    guard !Task.isCancelled else { throw LSEFailure.unavailable }
    var url = URL(string: "https://download.londonstrategicedge.com/v3/\(endpoint.rawValue)")!
    if endpoint != .usage { url.append(queryItems: [
      URLQueryItem(name: "market", value: "futures"),
      URLQueryItem(name: "symbol", value: symbol),
      URLQueryItem(name: "timeframe", value: timeframe),
      URLQueryItem(name: "data", value: "candles"),
      URLQueryItem(name: "format", value: "csv"),
      URLQueryItem(name: "adjusted", value: "0"),
    ] + window) }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 45)
    request.httpMethod = "GET"
    request.httpShouldHandleCookies = false
    request.setValue(key, forHTTPHeaderField: "X-API-Key")
    request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    request.setValue("application/json, text/csv", forHTTPHeaderField: "Accept")

    let config = Self.configuration()
    if let protocolClass { config.protocolClasses = [protocolClass] }
    let (results, completion) = AsyncStream<Result<Reply, LSEFailure>>.makeStream()
    let transfer = Transfer(endpoint: endpoint, minute: timeframe == "1m", completion: completion)
    let session = URLSession(configuration: config, delegate: transfer, delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    session.dataTask(with: request).resume()
    for await result in results {
      let reply = try result.get()
      guard reply.http.url == url else { throw LSEFailure.invalid }
      switch reply.http.statusCode {
      case 200: return reply
      case 401: throw LSEFailure.key
      case 403: throw LSEFailure.access
      case 404 where endpoint == .estimate: return reply
      case 404 where timeframe != "tick":
        if let result = try? JSONDecoder().decode(Estimate.self, from: reply.body),
          result.code == "data-unavailable" || result.code == "date-not-trading" {
          throw LSEFailure.missing
        }
        throw LSEFailure.unavailable
      case 413: throw LSEFailure.tooWide
      case 429, 503:
        guard reply.http.statusCode == 429 || reply.http.value(forHTTPHeaderField: "Retry-After") != nil
        else { throw LSEFailure.unavailable }
        throw LSEFailure.limited(Self.retryDelay(reply))
      case 404, 408, 500...599: throw LSEFailure.unavailable
      default: throw LSEFailure.invalid
      }
    }
    throw LSEFailure.unavailable
  }

  private static func retryDelay(_ reply: Reply) -> Int {
    struct Refusal: Decodable {
      let code: String?
      let retry_after: Int?
    }
    let refusal = try? JSONDecoder().decode(Refusal.self, from: reply.body)
    let header = reply.http.value(forHTTPHeaderField: "Retry-After").flatMap(Int.init)
    let day = 86_400, week = 7 * day
    if let delay = header, delay > 0 { return min(delay, week) }
    if let delay = refusal?.retry_after, delay > 0 { return min(delay, week) }
    let now = Int(Date().timeIntervalSince1970)
    switch refusal?.code {
    case "rows-exhausted": return day - now % day
    case "allowance-exhausted": return week - (now - 4 * day) % week // Monday, 00:00 UTC
    default: return 60
    }
  }

  // One task per session. URLSession serializes all mutation on its delegate queue.
  // Only the final result crosses into the caller, including on cancellation.
  private final class Transfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private let completion: AsyncStream<Result<Reply, LSEFailure>>.Continuation
    private var limit: Int
    private var body = Data()
    private var failure: LSEFailure?

    init(endpoint: Endpoint, minute: Bool, completion: AsyncStream<Result<Reply, LSEFailure>>.Continuation) {
      limit = minute ? 12 * 1024 * 1024 : (endpoint == .export ? maxCSV : maxJSON)
      self.completion = completion
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
      willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
      completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
      failure = .invalid
      completionHandler(nil)
      task.cancel()
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
      completionHandler: @escaping @Sendable (URLSession.ResponseDisposition) -> Void) {
      if (response as? HTTPURLResponse)?.statusCode != 200 { limit = maxJSON }
      if response.expectedContentLength > limit {
        failure = limit == maxCSV ? .tooWide : .invalid
        completionHandler(.cancel)
      } else {
        completionHandler(.allow)
      }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
      guard failure == nil else { return }
      guard data.count <= limit - body.count else {
        failure = limit == maxCSV ? .tooWide : .invalid
        dataTask.cancel()
        return
      }
      body.append(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
      defer { completion.finish() }
      if let failure {
        completion.yield(.failure(failure))
      } else if error == nil, let http = task.response as? HTTPURLResponse {
        completion.yield(.success((http, body)))
      } else {
        completion.yield(.failure(.unavailable))
      }
    }
  }
}
