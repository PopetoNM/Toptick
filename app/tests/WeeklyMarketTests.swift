import Foundation

private typealias JSON = [String: Any]
private let day = 86_400
private func check(_ condition: Bool, _ line: Int = #line) {
  precondition(condition, "WeeklyMarketTests.swift line \(line)")
}
private func bars(_ packet: JSON) -> [[Int]] { packet["bars"] as! [[Int]] }
private func encode(_ json: Any) throws -> Data {
  try JSONSerialization.data(withJSONObject: json, options: [.sortedKeys])
}

private final class Fixture {
  var now = 1_773_165_600
  var calls: [String] = []
  var wrong = false
  var offline = false
  func fetch(_ key: String, _ symbol: String, _ range: Range<Int>) throws -> (csv: Data, rows: Int) {
    check(key == "fixture" && ["NQ","ES"].contains(symbol))
    calls.append(symbol)
    if offline { throw NSError(domain: "private-token", code: 1) }
    check(range.count <= 28 * day && range.upperBound <= now - day)
    let p = symbol == "ES" ? 6000 : 21000
    func line(_ t: Int, _ volume: Int) -> String {
      let stamp = ISO8601DateFormatter().string(from: Date(timeIntervalSince1970:Double(t)))
      return "\(stamp),\(p),\(p+1),\(p),\(p).25,\(volume),1"
    }
    let csv = ["time,open,high,low,close,volume,trades",line(range.lowerBound+60,1),
      line(range.upperBound - (wrong ? 0 : 60),2)].joined(separator:"\n")
    return (Data(csv.utf8),2)
  }
  func events(_ date: Date, _ key: String) throws -> [JSON] {
    check(key == "fixture" && Int(date.timeIntervalSince1970) == now)
    calls.append("USD")
    return [["date":"2026-03-09", "time":"10:00", "id":"lse_1", "title":"Test", "impact":"medium",
      "forecast":"", "actual":"", "previous":""]]
  }
}

@main
struct WeeklyMarketTests {
  static func main() async throws {
    let dir = URL(fileURLWithPath: CommandLine.arguments[1])
    defer { try? FileManager.default.removeItem(at: dir) }
    let f = Fixture()
    func store() -> WeeklyData { WeeklyData(directory: dir, clock: { f.now }, credential: { "fixture" }, prices: f.fetch, events: f.events) }
    func call(_ text: String) async throws -> JSON {
      let result = try await store().market(WeeklyData.MarketAction(text)!)
      check(JSONSerialization.isValidJSONObject(result) && result["news"] == nil)
      check(result["symbol"] as? String == String(text.split(separator: ":")[1]))
      return result
    }
    for bad in ["market:YM:load", "market:ES:check", "market:NQ:delete:", "market:../:load", "market:ES:load\n"] {
      check(WeeklyData.MarketAction(bad) == nil)
    }
    let cold = try await call("market:ES:load")
    check(cold["bytes"] as? Int == 0 && f.calls.isEmpty && !FileManager.default.fileExists(atPath: dir.path))
    let news = await store().refresh(force: false)
    check(f.calls == ["NQ","USD"])
    let nqFile = dir.appendingPathComponent("weekly-data-v1.json")
    let esFile = dir.appendingPathComponent("weekly-es-v1.json")
    let ticks = dir.appendingPathComponent("LSE-NASDAQ100")
    try Data("ticks".utf8).write(to: ticks)
    var legacy = try JSONSerialization.jsonObject(with: Data(contentsOf: nqFile)) as! JSON
    legacy["version"] = 1
    legacy.removeValue(forKey: "legacyThrough")
    legacy.removeValue(forKey: "symbol")
    let original = try encode(legacy)
    try original.write(to: nqFile)
    check(try bars(await call("market:NQ:load")) == bars(news) && !bars(news).isEmpty)
    f.calls = []
    let es = try await call("market:ES:download")
    check(f.calls == ["ES"])
    check(try Data(contentsOf: nqFile) == original)
    check(bars(es).last == [f.now-day-60-14400, 600000, 600100, 600000, 600025, 2])
    check(try es["bytes"] as? Int == encode(bars(es)).count)
    check(try bars(await call("market:ES:load")) == bars(es))
    f.wrong = true
    let rejected = try await call("market:ES:download")
    check(bars(rejected) == bars(es) && (rejected["status"] as! String).contains("invalid"))
    f.wrong = false
    f.offline = true
    let failed = try await call("market:NQ:download")
    check(bars(failed) == bars(news) && !(failed["status"] as! String).contains("private-token"))
    let deleted = try await call("market:NQ:delete")
    check(bars(deleted).isEmpty && deleted["bytes"] as? Int == 0 && deleted["removed"] as? Bool == true)
    check(try encode(store().snapshot()["news"]!) == encode(news["news"]!) && legacy["published"] as? Int == f.now)
    check(try bars(await call("market:NQ:download")).isEmpty)
    f.calls = []
    f.now += 8 * day
    f.offline = false
    check(bars(await store().refresh(force: false)).isEmpty)
    check(bars(await store().refresh(force: true)).isEmpty && f.calls == ["USD", "USD"])
    check(try bars(await call("market:ES:load")) == bars(es))
    let restored = try await call("market:NQ:download")
    check(!bars(restored).isEmpty && bars(store().snapshot()) == bars(restored) && f.calls.last == "NQ")
    try original.write(to: esFile)
    do {
      _ = try await call("market:ES:load")
      preconditionFailure("Accepted an untagged NQ archive as ES")
    } catch {}
    check(try bars(await call("market:ES:delete")).isEmpty)
    check(!FileManager.default.fileExists(atPath: esFile.path) && bars(store().snapshot()) == bars(restored))
    check(try Data(contentsOf: ticks) == Data("ticks".utf8))
    print("Offline NQ/ES market action tests passed.")
  }
}
