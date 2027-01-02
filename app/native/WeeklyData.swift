import Foundation

/// Serial access from the app bridge. This file is independent of installed history and sessions.
struct WeeklyData {
  private static let day = 86_400
  private static let week = 7 * day
  private static let newYork = TimeZone(identifier: "America/New_York")!
  private static let maxBars = 1_000_000
  private static let maxReleases = 100_000
  private static let maxCache = 128 * 1024 * 1024

  enum Symbol: String, Codable { case NQ, ES }

  struct MarketAction {
    enum Operation: String { case load, download, delete }
    let symbol: Symbol
    let operation: Operation

    init?(_ action: String) {
      guard action.utf8.count <= 18 else { return nil }
      let parts = action.split(separator: ":", omittingEmptySubsequences: false)
      guard parts.count == 3, parts[0] == "market", let symbol = Symbol(rawValue: String(parts[1])),
        let operation = Operation(rawValue: String(parts[2])) else { return nil }
      self.symbol = symbol
      self.operation = operation
    }
  }

  private let directory: URL
  private func file(_ symbol: Symbol) -> URL {
    directory.appendingPathComponent(symbol == .NQ ? "weekly-data-v1.json" : "weekly-es-v1.json")
  }
  private let clock: () -> Int
  typealias Prices = (String, String, Range<Int>) async throws -> (csv: Data, rows: Int)
  typealias Events = (Date, String) async throws -> [[String:Any]]
  private let credential: () throws -> String
  private let prices: Prices
  private let events: Events

  init(directory: URL, clock: @escaping () -> Int = { Int(Date().timeIntervalSince1970) },
    credential: @escaping () throws -> String,
    prices: @escaping Prices = { try await LSEClient(key: $0).minuteCandles(symbol: $1, range: $2) },
    events: @escaping Events) {
    self.directory = directory
    self.clock = clock
    self.credential = credential
    self.prices = prices
    self.events = events
  }

  private func key() throws -> String {
    guard let value = try? credential(), !value.isEmpty else { throw LSEFailure.key }
    return value
  }

  private enum Problem: String, Error, Codable {
    case invalid = "invalid data"
    case stale = "stale feed"
    case unavailable = "unavailable"
    case key = "connect London Strategic Edge"
    case access = "access denied"
    case limited = "rate limited"
    case partial = "limited history"
    case full = "local history full, earlier replays kept"
  }

  private struct Schedule: Codable {
    var checked = 0
    var success = 0
    var next = 0
    var failures = 0
    var problem: Problem?

    func due(_ now: Int, _ force: Bool) -> Bool {
      now >= next || (force && problem != .limited)
    }

    mutating func record(_ now: Int, _ error: Error? = nil) {
      checked = now
      guard let error else {
        success = now
        failures = 0
        problem = nil
        next = now + week
        return
      }
      var retry = 0
      switch error {
      case LSEFailure.limited(let seconds):
        retry = min(week, seconds)
        problem = .limited
      case LSEFailure.key: problem = .key
      case LSEFailure.access: problem = .access
      case LSEFailure.invalid, LSECacheError.unsupported: problem = .invalid
      default: problem = error as? Problem ?? .unavailable
      }
      failures = min(failures + 1, 6)
      let backoff = min(day, 3600 << (failures - 1))
      next = now + max(backoff, retry)
    }

    func note(_ now: Int, stale: Bool) -> String {
      var words: [String] = []
      if let problem { words.append(problem.rawValue) }
      if success > 0 && (now > success + week || stale) && problem != .stale { words.append("stale") }
      return words.isEmpty ? "" : " (" + words.joined(separator: ", ") + ")"
    }
  }

  private struct Cache: Codable {
    var version = 2
    // UTC inclusive boundary. A v1 prefix stays byte-for-byte unchanged.
    var legacyThrough: Int? = 0
    // Untagged v1 files predate ES and are accepted only in the NQ location.
    var symbol: Symbol?
    var removed: Bool?
    var prices = Schedule()
    var calendar = Schedule()
    // Keep UTC until export. A single fixed GMT offset would shift bars across DST.
    var bars: [[Int]] = []
    var releases: [Release] = []
    var published = 0
  }

  func snapshot() -> [String: Any] {
    Self.output(load(.NQ) ?? Cache(), at: clock())
  }

  func refresh(force: Bool) async -> [String: Any] {
    let now = clock()
    guard let original = load(.NQ) else {
      var result = Self.output(Cache(), at: now)
      result["status"] = "Could not read weekly data. Original file kept."
      result["next"] = now + 3600
      return result
    }
    // A backwards clock adjustment must never rewrite a cache with an earlier cutoff.
    guard now >= max(original.prices.checked, original.calendar.checked) else {
      return Self.output(original, at: now)
    }
    var cache = original
    let pricesDue = cache.removed != true && cache.prices.due(now, force)
    let calendarDue = cache.calendar.due(now, force)
    guard pricesDue || calendarDue else { return Self.output(cache, at: now) }

    let access = Result { try key() }
    if pricesDue { await updatePrices(.NQ, now: now, cache: &cache, access: access) }
    if calendarDue {
      do {
        let input = try await events(Date(timeIntervalSince1970: Double(now)), access.get())
        cache.releases = try Self.calendar(input, now: now)
        cache.published = now
        cache.calendar.record(now)
      } catch {
        cache.calendar.record(now, error)
      }
    }

    do {
      try save(cache, as: .NQ)
      return Self.output(cache, at: now)
    } catch {
      var result = Self.output(original, at: now)
      result["status"] = "Could not save weekly data. " + (result["status"] as? String ?? "")
      result["checked"] = now
      result["next"] = now + 3600
      return result
    }
  }

  private func updatePrices(_ symbol: Symbol, now: Int, cache: inout Cache,
    access: Result<String,Error>) async {
    do {
      // One export, including the previous seam. At least one week covers
      // exchange closures. A first sync or long absence covers up to 28 days.
      let end = (now - Self.day) / 60 * 60
      let start = max((now - 28 * Self.day + 59) / 60 * 60,
        min(end - Self.week, (cache.bars.last?.first ?? 0) - 3600))
      let file = try await prices(access.get(), symbol.rawValue, start..<end)
      let incoming = try Self.quotes(file.csv, rows: file.rows, range: start..<end)
      var merged = Dictionary(uniqueKeysWithValues: cache.bars.map { ($0[0], $0) })
      for row in incoming where row[0] > (cache.legacyThrough ?? 0) { merged[row[0]] = row }
      guard merged.count <= Self.maxBars else { throw Problem.full }
      cache.bars = merged.keys.sorted().compactMap { merged[$0] }
      cache.prices.record(now)
    } catch { cache.prices.record(now, error) }
  }

  func market(_ action: MarketAction) async throws -> [String: Any] {
    let symbol = action.symbol
    let now = clock()
    if action.operation == .delete && symbol == .ES {
      // Unlink only this optional file, never the weekly directory or tick store.
      let path = file(.ES).path
      if unlink(path) != 0 && errno != ENOENT { throw Problem.unavailable }
      var result = try Self.marketOutput(Cache(), symbol, at: now)
      result["status"] = "ES removed"
      return result
    }
    guard var cache = load(symbol) else { throw Problem.invalid }
    switch action.operation {
    case .load: break
    case .delete:
      // NQ shares the news archive. Commit the opt-out and removal together.
      cache.bars = []
      cache.legacyThrough = 0
      cache.removed = true
      if cache.prices.problem != .limited { cache.prices = Schedule() }
      try save(cache, as: symbol)
    case .download:
      if now >= cache.prices.checked && cache.prices.due(now, true) {
        await updatePrices(symbol, now: now, cache: &cache, access: Result { try key() })
        if !cache.bars.isEmpty { cache.removed = nil }
        try save(cache, as: symbol)
      }
    }
    return try Self.marketOutput(cache, symbol, at: now)
  }

  private func save(_ value: Cache, as symbol: Symbol) throws {
    var cache = value
    cache.symbol = symbol
    let data = try JSONEncoder().encode(cache)
    guard data.count <= Self.maxCache else { throw Problem.full }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try data.write(to: file(symbol), options: .atomic)
  }

  private func load(_ symbol: Symbol) -> Cache? {
    let file = file(symbol)
    let info: [FileAttributeKey: Any]
    do { info = try FileManager.default.attributesOfItem(atPath: file.path) }
    catch CocoaError.fileReadNoSuchFile { return Cache() }
    catch { return nil }
    guard info[.type] as? FileAttributeType == .typeRegular, let size = info[.size] as? Int, size <= Self.maxCache,
      let data = try? Data(contentsOf: file), data.count <= Self.maxCache,
      var cache = try? JSONDecoder().decode(Cache.self, from: data),
      cache.version == 1 || (cache.version == 2 && cache.symbol == symbol && cache.legacyThrough != nil),
      (cache.symbol ?? .NQ) == symbol, cache.removed != true || (symbol == .NQ && cache.bars.isEmpty),
      symbol == .NQ || (cache.releases.isEmpty && cache.published == 0),
      cache.bars.count <= Self.maxBars, cache.releases.count <= Self.maxReleases,
      [cache.prices, cache.calendar].allSatisfy({
        (0...6).contains($0.failures) && (0...4_102_444_800).contains($0.checked)
          && (0...$0.checked).contains($0.success) && (0...4_200_000_000).contains($0.next)
      }),
      cache.published >= 0, cache.published <= cache.calendar.checked + 300
    else { return nil }
    var last = 0
    for row in cache.bars {
      guard Self.validBar(row), row[0] > last, row[0] + 60 <= cache.prices.checked - Self.day else {
        return nil
      }
      last = row[0]
    }
    if cache.version == 1 {
      cache.legacyThrough = last
      cache.version = 2
    }
    guard cache.legacyThrough == 0 || cache.bars.contains(where: { $0[0] == cache.legacyThrough }) else { return nil }
    let iso = ISO8601DateFormatter()
    var ids = Set<String>()
    let cutoff = Self.isoString(Self.wall(min(cache.published, cache.calendar.checked)), iso)
    for item in cache.releases {
      guard item.valid, ids.insert(item.id).inserted,
        Self.validDay(item.day, iso), item.completed(by: cutoff)
      else { return nil }
    }
    return cache
  }

  private static func wall(_ utc: Int) -> Int {
    utc + newYork.secondsFromGMT(for: Date(timeIntervalSince1970: Double(utc)))
  }

  private static func isoString(_ utc: Int, _ iso: ISO8601DateFormatter) -> String {
    iso.string(from: Date(timeIntervalSince1970: Double(utc)))
  }

  private static func minutes(_ cache: Cache, _ symbol: Symbol, at now: Int) -> ([[Int]], String) {
    var bars: [[Int]] = []
    bars.reserveCapacity(cache.bars.count)
    var latest = 0
    for var row in cache.bars where row[0] + 60 <= now - day {
      let et = wall(row[0])
      guard et > (bars.last?.first ?? 0) else { continue }
      latest = row[0]
      row[0] = et
      bars.append(row)
    }
    let coverage = latest == 0 ? "no data" : "through " + isoString(wall(latest), ISO8601DateFormatter()).prefix(10)
    let label = cache.removed == true ? "removed" : String(coverage)
    let legacy = legacyTime(cache)
    let stamp = String(isoString(legacy, ISO8601DateFormatter()).prefix(16)).replacingOccurrences(of: "T", with: " ")
    let origin = legacy == 0 ? "" : " (legacy through \(stamp) ET)"
    return (bars, symbol.rawValue + " " + label + origin + cache.prices.note(now, stale: latest < now - 5 * day))
  }

  private static func legacyTime(_ cache: Cache) -> Int {
    guard let utc = cache.legacyThrough, utc > 0 else { return 0 }
    return wall(utc)
  }

  private static func marketOutput(_ cache: Cache, _ symbol: Symbol, at now: Int) throws -> [String: Any] {
    let (bars, status) = minutes(cache, symbol, at: now)
    // Size of the stored UTC minute array only. Never count news or ticks as minute data.
    let bytes = cache.bars.isEmpty ? 0 : try JSONEncoder().encode(cache.bars).count
    return ["symbol": symbol.rawValue, "bars": bars, "legacyThrough": legacyTime(cache), "status": status, "bytes": bytes,
      "checked": cache.prices.checked, "next": cache.prices.next, "removed": cache.removed == true]
  }

  private static func output(_ cache: Cache, at now: Int) -> [String: Any] {
    let (bars, prices) = minutes(cache, .NQ, at: now)
    let iso = ISO8601DateFormatter()
    var news: [String: [[Any]]] = [:]
    let cutoff = isoString(wall(now), iso)
    for item in cache.releases where item.completed(by: cutoff) {
      news[item.day, default: []].append(item.wire)
    }
    let usd = news.keys.max().map { "through " + $0 } ?? "no data"
    let oldNews = (news.keys.max() ?? "") < String(isoString(wall(now - week), iso).prefix(10))
    let calendar = "USD " + usd + cache.calendar.note(now, stale: cache.published < now - week || oldNews)
    return [
      "bars": bars, "news": news, "legacyThrough": legacyTime(cache), "status": prices + " · " + calendar,
      "checked": max(cache.prices.checked, cache.calendar.checked),
      "next": cache.removed == true ? cache.calendar.next : min(cache.prices.next, cache.calendar.next),
    ]
  }

  // LSE's intraday files carry UTC bar opens, prices in points, ordinary
  // contract volume and a separate trade count. Reject incomplete exports.
  static func quotes(_ csv: Data, rows: Int, range: Range<Int>) throws -> [[Int]] {
    guard rows > 0, rows <= range.count / 60 else { throw Problem.invalid }
    var bars = [[Int]]()
    bars.reserveCapacity(rows)
    try csv.withUnsafeBytes { raw in
      let bytes = raw.bindMemory(to: UInt8.self)
      var reader = LSEFields(bytes)
      for column in ["time", "open", "high", "low", "close", "volume", "trades"] {
        guard try reader.field(column == "trades").elementsEqual(column.utf8) else { throw Problem.invalid }
      }
      var previous = 0
      for _ in 0..<rows {
        let stamp = try reader.field(false)
        guard (19...30).contains(stamp.count),
          let time = LSEClient.timestamp(String(decoding: stamp, as: UTF8.self)), time.nanoseconds == 0,
          range.contains(time.seconds), time.seconds > previous else { throw Problem.invalid }
        var row = [time.seconds]
        for _ in 0..<4 { row.append(Int(try reader.number(false, places: 2))) }
        row.append(Int(try reader.number(false, places: 0)))
        _ = try reader.number(true, places: 0)
        guard validBar(row) else { throw Problem.invalid }
        bars.append(row)
        previous = time.seconds
      }
      guard reader.cursor == bytes.count else { throw Problem.invalid }
    }
    guard bars[0][0] <= range.lowerBound + 4 * day, bars[rows - 1][0] >= range.upperBound - 4 * day
    else { throw Problem.stale }
    return bars
  }

  private static func validBar(_ row: [Int]) -> Bool {
    guard row.count == 6, (946_684_800...Int(Int32.max)).contains(row[0]), row[0] % 60 == 0,
      (0...Int(Int32.max)).contains(row[5]),
      row[1...4].allSatisfy({ $0 > 0 && $0 <= Int(Int32.max) && $0 % 25 == 0 })
    else { return false }
    return row[3] <= min(row[1], row[4]) && row[2] >= max(row[1], row[4])
  }

  private struct Release: Codable {
    static let impacts = ["high", "medium", "low", "holiday"]
    let id, day: String
    let time: String?
    let impact, title, actual, forecast, previous: String

    var wire: [Any] {
      [time.map { $0 as Any } ?? NSNull(), impact, title, actual, forecast, previous, id.hasPrefix("lse_") ? "calendar" : "quark"]
    }


    func completed(by cutoffET: String) -> Bool {
      let date = String(cutoffET.prefix(10))
      guard day == date else { return day < date }
      guard let time, time != "All day" else { return false }
      return time <= String(cutoffET.dropFirst(11).prefix(5))
    }

    var valid: Bool {
      guard id.range(of: #"^(?:ff_[\w-]{1,37}|lse_[0-9]{1,32})$"#, options: .regularExpression) != nil, !title.trimmingCharacters(in: .whitespaces).isEmpty,
        title.count <= 160, Self.impacts.contains(impact), impact != "holiday" || time == "All day",
        [actual, forecast, previous].allSatisfy({ $0.count <= 40 }),
        [id, title, actual, forecast, previous].allSatisfy({ $0.rangeOfCharacter(from: .controlCharacters) == nil })
      else { return false }
      guard let time, time != "All day" else { return true }
      return time.range(of: #"^([01][0-9]|2[0-3]):[0-5][0-9]$"#, options: .regularExpression) != nil
    }

    private var order: (String, String, Int, String) {
      (day, time == "All day" ? "" : time ?? "", Self.impacts.firstIndex(of: impact) ?? 4, title)
    }
    static func before(_ a: Self, _ b: Self) -> Bool { a.order < b.order }
  }

  private static func validDay(_ day: String, _ iso: ISO8601DateFormatter) -> Bool {
    let text = day + "T00:00:00Z"
    guard let date = iso.date(from: text) else { return false }
    return iso.string(from: date) == text
  }

  private static func calendar(_ input: [[String:Any]], now: Int) throws -> [Release] {
    guard !input.isEmpty, input.count <= maxReleases else { throw Problem.invalid }
    let iso = ISO8601DateFormatter(), cutoff = isoString(wall(now), iso)
    var ids = Set<String>(), result = [Release]()
    for row in input {
      guard let id = row["id"] as? String, id.hasPrefix("lse_"), ids.insert(id).inserted,
        let date = row["date"] as? String, validDay(date, iso),
        row["time"] is NSNull || row["time"] is String,
        let impact = row["impact"] as? String, let title = row["title"] as? String,
        let actual = row["actual"] as? String, let forecast = row["forecast"] as? String,
        let previous = row["previous"] as? String else { throw Problem.invalid }
      let item = Release(id: id, day: date, time: row["time"] as? String, impact: impact,
        title: title, actual: actual, forecast: forecast, previous: previous)
      guard item.valid else { throw Problem.invalid }
      if item.completed(by: cutoff) { result.append(item) }
    }
    guard !result.isEmpty else { throw Problem.invalid }
    return result.sorted(by: Release.before)
  }
}
