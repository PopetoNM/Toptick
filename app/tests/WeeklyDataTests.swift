import CryptoKit
import Foundation

private typealias JSON = [String: Any]
private typealias CalendarRows = [String: [[Any]]]
private let day = 86_400

private func check(_ condition: Bool, _ message: String, line: Int = #line) {
  if !condition { fatalError("WeeklyDataTests.swift:\(line): \(message)") }
}

private func encode(_ json: JSON) throws -> Data {
  try JSONSerialization.data(withJSONObject: json, options: [.sortedKeys])
}

private func stamp(_ text: String) -> Int {
  Int(ISO8601DateFormatter().date(from: text)!.timeIntervalSince1970)
}

private func iso(_ seconds: Int) -> String {
  ISO8601DateFormatter().string(from: Date(timeIntervalSince1970: Double(seconds)))
}

private func bars(_ snapshot: JSON) -> [[Int]] { snapshot["bars"] as! [[Int]] }
private func news(_ snapshot: JSON) -> CalendarRows { snapshot["news"] as! CalendarRows }
private func status(_ snapshot: JSON) -> String { snapshot["status"] as! String }
private func checked(_ snapshot: JSON) -> Int { snapshot["checked"] as! Int }
private func next(_ snapshot: JSON) -> Int { snapshot["next"] as! Int }

private func verify(_ snapshot: JSON, _ label: String) {
  let rows = bars(snapshot)
  let days = news(snapshot)
  check(snapshot.keys.sorted() == ["bars", "checked", "legacyThrough", "news", "next", "status"], "bridge keys")
  check(JSONSerialization.isValidJSONObject(snapshot), "must be plain JSON")
  check(!rows.isEmpty && !days.isEmpty, "\(label) missing data: \(status(snapshot))")
  var last = 0
  for row in rows {
    check(row.count == 6 && row[0] % 60 == 0 && row[0] > last, "strict ET minute ordering")
    check(row[1...4].allSatisfy { $0 > 0 && $0 % 25 == 0 }, "quarter points in cents")
    check(row[3] <= min(row[1], row[4]) && row[2] >= max(row[1], row[4]) && row[5] >= 0, "OHLCV")
    let utc = (4...5).map { row[0] + $0 * 3600 }.first {
      let date = Date(timeIntervalSince1970: Double($0))
      return $0 + TimeZone(identifier: "America/New_York")!.secondsFromGMT(for: date) == row[0]
    }!
    check(utc + 60 <= checked(snapshot) - day, "24 hours since close")
    last = row[0]
  }
  let entries = days.values.flatMap { $0 }
  for row in entries {
    check(row.count == 7 && (row[6] as? String) == "calendar", "news wire format")
  }
  let first = iso(rows.first![0]).prefix(16)
  let final = iso(rows.last![0]).prefix(16)
  let actuals = entries.filter { ($0[3] as? String) != "" }.count
  print("\(label): \(rows.count) NQ bars \(first)–\(final) ET, \(entries.count) USD entries " +
    "\(days.keys.min()!)–\(days.keys.max()!) (\(actuals) actuals). \(status(snapshot))")
}

private let start = stamp("2026-03-10T18:00:00Z")
private let header = "\"time\",\"open\",\"high\",\"low\",\"close\",\"volume\",\"trades\""
private func line(_ time: Int, _ volume: Int = 33) -> String {
  "\"\(iso(time))\",21000,21001,20999,21000.25,\(volume),1"
}

private final class Fixture {
  var now = start + 37
  var windows: [Range<Int>] = []
  var reads = 0, newsCalls = 0
  var priceError: LSEFailure?
  var offline = false, skipNews = false, stale = false, huge = false
  func store(_ path: URL) -> WeeklyData {
    WeeklyData(directory: path, clock: { self.now }, credential: {
      self.reads += 1
      if self.offline { throw LSEFailure.key }
      return "fixture"
    }, prices: { key, symbol, range in
      check(key == "fixture" && symbol == "NQ", "personal key and symbol")
      self.windows.append(range)
      if let error = self.priceError { throw error }
      let csv = [header, line(range.lowerBound),
        line(self.stale ? range.lowerBound + 60 : range.upperBound - 60, 85)].joined(separator:"\r\n")
      return (Data(csv.utf8),2)
    }, events: { now, key in
      self.newsCalls += 1
      check(key == "fixture" && Int(now.timeIntervalSince1970) == self.now, "shared credential")
      if self.skipNews { throw NSError(domain:"private-token",code:1) }
      if self.huge {
        return (0...10_000).map { ["date":"2026-03-09", "time":"10:00", "id":"lse_\($0)",
          "title":"Fixture \($0)", "impact":"low", "actual":"", "forecast":"", "previous":""] }
      }
      let date = String(iso(self.now).prefix(10))
      let csv = """
      id,date,time,datetime,region_code,event,period_hint,actual,previous,consensus,forecast
      1,\(date),13:30,\(date) 13:30:00,US,Report,,2,1,3,
      2,\(date),22:00,\(date) 22:00:00,US,Future,,3,2,1,
      """
      let script = URL(fileURLWithPath: "windows/calendar.cjs")
      return try PersonalCalendar.parse(Data(csv.utf8), now:now, script:script)
    })
  }
}

// Exercise the real transport without ever opening a socket.
private final class Mock: URLProtocol, @unchecked Sendable {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}
  override func startLoading() {
    let url = request.url!
    let parts = URLComponents(url:url,resolvingAgainstBaseURL:false)!
    check(url.scheme == "https" && url.host == "download.londonstrategicedge.com" && url.path == "/v3/export","endpoint")
    let key = request.value(forHTTPHeaderField:"X-API-Key")!
    check(!url.absoluteString.contains(key) && !request.httpShouldHandleCookies, "header only")
    let symbol = key == "fixture-NQ" ? "NASDAQ100" : "SP500"
    let params = Dictionary(uniqueKeysWithValues:parts.queryItems!.map { ($0.name,$0.value!) })
    check(params == ["market":"futures","symbol":symbol,"timeframe":"1m","data":"candles",
      "from":iso(start),"to":iso(start+60),"adjusted":"0","format":"csv"],"minute query")
    let file = Data((header + "\n" + line(start)).utf8)
    let name = key == "fixture-wrong" ? "MICROSP500" : symbol
    let fields = ["Content-Type":"text/csv","Content-Length":String(file.count),"X-Export-Rows":"1",
      "Content-Disposition":"attachment; filename=\"\(name)_futures_1m_fixture.csv\"","X-Lse3-Adjusted":"0",
      "X-Checksum-Sha256":SHA256.hash(data:file).map { String(format:"%02x",$0) }.joined()]
    let reply = HTTPURLResponse(url:url,statusCode:200,httpVersion:"HTTP/1.1",headerFields:fields)!
    client!.urlProtocol(self,didReceive:reply,cacheStoragePolicy:.notAllowed)
    client!.urlProtocol(self,didLoad:file)
    client!.urlProtocolDidFinishLoading(self)
  }
}

@main
struct WeeklyDataTests {
  static func main() async throws {
    let dir = URL(fileURLWithPath: CommandLine.arguments[1])
    try await transport()
    try await normalization(dir.appendingPathComponent("normal"))
    try await recovery(dir.appendingPathComponent("retry"))
    try await migration(dir.appendingPathComponent("migration"))
    print("Offline LSE minutes and calendar tests passed.")
  }

  static func transport() async throws {
    for name in ["NQ","ES","wrong"] {
      let api = LSEClient(key:"fixture-" + name,protocolClass:Mock.self)
      do {
        let file = try await api.minuteCandles(symbol:name == "NQ" ? "NQ":"ES",range:start..<start+60)
        check(name != "wrong" && file.rows == 1, "wrong filename")
      } catch LSEFailure.invalid { check(name == "wrong","valid export") }
    }
    for bad in [line(start+1),line(start+60),line(start-60),line(start,-1),
      line(start).replacingOccurrences(of:"21000.25",with:"21000.26"),
      line(start).replacingOccurrences(of:"21001",with:"20900"),
      line(start).replacingOccurrences(of:"Z",with:".01Z"),
      line(start).replacingOccurrences(of:",33,",with:",2.5,")] {
      do {
        _ = try WeeklyData.quotes(Data((header+"\n"+bad).utf8),rows:1,range:start..<start+60)
        check(false,"invalid candle")
      } catch {}
    }
  }

  static func normalization(_ dir: URL) async throws {
    let f = Fixture(), store = f.store(dir)
    check(bars(store.snapshot()).isEmpty && f.reads == 0,"cold read")
    let packet = await store.refresh(force:false)
    verify(packet,"synthetic")
    check(f.windows == [(start-28*day+60)..<(start-day)],"minute window")
    check(bars(packet).first == [start-28*day+60-18000,2100000,2100100,2099900,2100025,33],"EST")
    check(bars(packet).last![0] == start-day-60-14400,"EDT")
    check(news(packet)["2026-03-10"]?.count == 1 && news(packet)["2026-03-10"]?[0][0] as? String == "09:30","cutoff")
    check(checked(packet) == f.now && next(packet) == f.now + 7*day,"weekly cadence")
    check(try encode(f.store(dir).snapshot()) == encode(packet),"offline round trip")
    f.now -= day
    let earlier = await store.refresh(force:true)
    check(bars(earlier).count == 1 && news(earlier).isEmpty,"backwards clock")
    f.now += 8*day - 1
    _ = await f.store(dir).refresh(force:false)
    check(f.reads == 1,"no early polls")
    f.now += 1
    let update = await store.refresh(force:false)
    check(bars(update).first == bars(packet).first && bars(update).count > 2,"retention")
    check(news(update)["2026-03-10"] == nil && f.newsCalls == 2,"full replacement")
    f.huge = true
    let many = await store.refresh(force:true)
    check(news(many)["2026-03-09"]?.count == 10001, "more than 10k")
    check(news(store.snapshot())["2026-03-09"]?.count == 10001, "large restart")
  }

  static func recovery(_ dir: URL) async throws {
    let f = Fixture(), store = f.store(dir)
    f.offline = true
    check(status(await store.refresh(force:false)).contains("connect London Strategic Edge"),"key missing")
    check(f.windows.isEmpty && f.newsCalls == 0,"no network")
    f.offline = false
    f.skipNews = true
    let first = await store.refresh(force:true)
    check(!bars(first).isEmpty && news(first).isEmpty && !status(first).contains("private-token"),"redaction")
    f.now = next(first)
    f.skipNews = false
    let good = await f.store(dir).refresh(force:false)
    check(f.windows.count == 1 && !news(good).isEmpty,"independent calendar retry")
    f.priceError = .limited(10800)
    let limited = await store.refresh(force:true)
    check(status(limited).contains("rate limited") && next(limited) == f.now+10800,"retry delay")
    _ = await f.store(dir).refresh(force:true)
    check(f.windows.count == 2,"no forced retry")
    f.priceError = nil
    f.stale = true
    f.now += 10800
    let stale = await store.refresh(force:false)
    check(status(stale).contains("stale feed") && bars(stale) == bars(first),"reject stale")
  }

  static func migration(_ dir: URL) async throws {
    let f = Fixture(), store = f.store(dir)
    let first = await store.refresh(force:false)
    let path = dir.appendingPathComponent("weekly-data-v1.json")
    var old = try JSONSerialization.jsonObject(with: Data(contentsOf:path)) as! JSON
    old["version"] = 1
    old.removeValue(forKey:"legacyThrough")
    old.removeValue(forKey:"symbol")
    var releases = old["releases"] as! [JSON]
    releases[0]["id"] = "ff_old"
    old["releases"] = releases
    try encode(old).write(to:path)
    f.skipNews = true
    f.now += 7*day
    let mixed = await f.store(dir).refresh(force:false)
    check(mixed["legacyThrough"] as? Int == bars(first).last![0],"migration cutoff")
    check(bars(mixed).prefix(2).elementsEqual(bars(first)) && bars(mixed).count == 3,"frozen legacy observations")
    check(news(mixed)["2026-03-10"]?[0][6] as? String == "quark","old calendar kept")
    f.skipNews = false
    let fresh = await store.refresh(force:true)
    check(news(fresh)["2026-03-10"] == nil && !news(fresh).isEmpty,"atomic calendar replacement")
    let damaged = Data("truncated".utf8)
    try damaged.write(to:path)
    let failure = await store.refresh(force:true)
    check(status(failure).contains("Could not read"),"report corrupted cache")
    check(try Data(contentsOf:path) == damaged,"preserve corrupted file")
  }
}
