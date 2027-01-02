import Foundation

protocol LSETickSource: Sendable {
  func latest() async throws -> Int
  func ticks(from: Int, to: Int) async throws -> (csv: Data, rows: Int)
}
extension LSEClient: LSETickSource {}

// One writer in LSETickBridge. Readers see a day only after all three files are
// complete and the new index has been atomically committed. No replay eviction.
struct LSETickStore: Sendable {
  let directory: URL
  private static let week = 7 * 86_400
  private static let reserve = 1_500_000_000
  private let capacity: @Sendable (URL) throws -> Int

  init(directory: URL, capacity: @escaping @Sendable (URL) throws -> Int = { url in
    try url.resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity ?? 0
  }) {
    self.directory = directory
    self.capacity = capacity
  }

  private var file: URL { directory.appendingPathComponent("index-v1.json") }
  private struct Index: Codable {
    var days = [Int:LSEDay]()
    var empty = [Int:Int]()
    var cursor: Int?
    var next = 0
    var checked = 0
    var limitedUntil = 0
    var failures = 0
    var status = ""
  }

  private func index() throws -> Index {
    guard FileManager.default.fileExists(atPath: file.path) else { return Index() }
    guard let data = try? Data(contentsOf: file), data.count < 8_000_000,
      let result = try? JSONDecoder().decode(Index.self, from: data),
      result.days.allSatisfy({ day, entry in
        (1...24_854).contains(day) && entry.first <= entry.last &&
        entry.first / 86_400 == day && entry.last / 86_400 == day &&
        (1...LSETickPage.limit).contains(entry.tape.count / 16) &&
        (1...86_400).contains(entry.bars.count / 24) && (1...1440).contains(entry.minutes.count / 24)
      }), (1...24_854).contains(result.cursor ?? 1)
    else { throw LSECacheError.damaged }
    return result
  }

  private func save(_ index: Index) throws {
    try JSONEncoder().encode(index).write(to: file, options: .atomic)
  }

  // An unreadable Nasdaq tick index must not hide an independent key
  // check or block a micro futures download. Leave the index untouched.
  func connectionSnapshot(now: Int) -> [String:Any] {
    do { return try snapshot() }
    catch {
      return ["tickIssue": true, "next": now + 3600, "checked": 0,
        "limitedUntil": 0, "empty": [Int](), "status": ""]
    }
  }

  func snapshot() throws -> [String:Any] {
    let store = try index()
    var result: [String:Any] = ["next":store.next, "checked":store.checked,
      "limitedUntil":store.limitedUntil, "status":store.status, "empty":store.empty.keys.sorted()]
    let days = store.days
    if let start = days.keys.min(), let end = days.keys.max() {
      var index = [String:[Int]](), rows = 0, events = 0
      for (day, page) in days {
        index[String(day)] = [page.first,page.last,page.bars.count / 24]
        rows += page.bars.count / 24
        events += page.tape.count / 16
      }
      result["entry"] = ["first":days[start]!.first,"cursor":days[end]!.last,
        "rows":rows,"days":index,"finished":true] as [String:Any]
      result["ticks"] = events
    }
    return result
  }

  func read(_ series: LSEDay.Series, days: [Int]) throws -> Data {
    let maxDays = series == .tape ? 1 : (series == .bars ? 10 : 160)
    guard (1...maxDays).contains(days.count), days == Set(days).sorted(),
      days.allSatisfy({ (1...24_854).contains($0) }) else { throw LSEFailure.invalid }
    let entries = try index().days
    var result = Data()
    for day in days {
      if let page = entries[day] {
        result.append(try page.read(series, day: day, directory: directory))
      }
    }
    return result
  }

  static func message(_ error: Error) -> String {
    switch error {
    case LSEFailure.key: return "LSE rejected the key. Reconnect your personal account."
    case LSEFailure.access: return "Access denied. Check Global Markets access on your LSE account."
    case LSEFailure.limited: return "LSE limit reached. The download will resume after the reset."
    case LSEFailure.unavailable: return "London Strategic Edge is unavailable. Saved ticks are still usable."
    case LSEFailure.invalid: return "Tick data failed validation. The affected day was not added."
    case LSECacheError.damaged: return "Could not verify local tick data. Existing files were kept."
    case LSECacheError.capacity: return "Tick download paused. Keep at least 1.5 GB free."
    case LSECacheError.stale: return "LSE has no recent complete days. Retrying later."
    case LSECacheError.interrupted: return "More days to download. Progress saved."
    case LSEFailure.tooWide, LSECacheError.unsupported: return "This tick export is outside the supported NQ format or size."
    default: return "Could not store tick data. Check free disk space."
    }
  }

  // Request one ET calendar day at a time. Split only if the free per-export
  // ceiling was reached. Adjacent slices are half-open, never deduplicated.
  private func fetch(_ client: any LSETickSource, range: Range<Int>, into page: inout LSETickPage) async throws {
    do {
      let (csv, rows) = try await client.ticks(from: range.lowerBound, to: range.upperBound)
      try page.append(csv, rows: rows, range: range)
    } catch LSEFailure.tooWide {
      guard range.count > 3600 else { throw LSEFailure.tooWide }
      let mid = range.lowerBound + range.count / 2
      try await fetch(client, range: range.lowerBound..<mid, into: &page)
      try await fetch(client, range: mid..<range.upperBound, into: &page)
    }
  }

  func due(now: Int, force: Bool) throws -> Bool {
    let state = try index()
    return now >= state.checked && now >= state.limitedUntil && (force || now >= state.next)
  }

  func refresh(_ source: any LSETickSource, now: Int, force: Bool,
               preview: Int? = nil) async throws {
    guard try due(now: now, force: force) else { return }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    var state = try index()
    state.checked = now
    // Save a short retry time before network access. Quitting mid-download
    // leaves completed days available and does not defer a restart for a week.
    state.next = now + 3600
    state.status = "Download interrupted. Completed days are available offline."
    try save(state)
    do {
      let latest: Int
      if let preview { latest = preview } else { latest = try await source.latest() }
      guard latest > 0, latest <= now + 300, latest < Int(Int32.max) else { throw LSEFailure.invalid }
      // Never seal today's partial file. Require a later ET date in the
      // provider's own tape and delay by at least 24h, like the news panel's NQ bars.
      let end = LSEClock.wall(min(latest, now - 86_400)) / 86_400 - 1
      guard end > 7, latest > now - 14 * 86_400 else { throw LSECacheError.stale }
      let first = state.cursor ?? end - 6
      // Empty weekdays may be holidays or late data. Show them as gaps,
      // revisit them for two weeks and never synthesize trades.
      let recheck = state.empty.compactMap { day, last in
        day >= end - 14 && day < first && now - last >= 86_400 ? day : nil
      }.sorted()
      let missing = first <= end ? Array(first...min(end,first+9)) : []
      var added = 0
      for day in recheck + missing {
        try Task.checkCancellation()
        // Saturday is closed. Sunday evening belongs to the Sunday file.
        if (day + 4) % 7 != 6 && state.days[day] == nil {
          guard try capacity(directory) > Self.reserve + 128_000_000 else { throw LSECacheError.capacity }
          var page = LSETickPage()
          try await fetch(source, range: LSEClock.bounds(day), into: &page)
          if page.ticks.isEmpty {
            state.empty[day] = now
          } else {
            guard try capacity(directory) > Self.reserve + (page.ticks.count + page.bars.count + page.minutes.count) * 4
              else { throw LSECacheError.capacity }
            state.days[day] = try page.store(day: day, directory: directory)
            state.empty.removeValue(forKey: day)
            added += page.ticks.count / 4
          }
        }
        state.cursor = max(day + 1, state.cursor ?? day + 1)
        try save(state)
      }
      guard (state.cursor ?? 0) > end else { throw LSECacheError.interrupted }
      guard let last = state.days.keys.max(), last >= end - 6, latest > now - Self.week else {
        throw LSECacheError.stale
      }
      state.status = added > 0 ? "Updated. Choose NQ · LSE in New session." : "No new complete days yet."
      state.next = now + Self.week
      state.failures = 0
      state.limitedUntil = 0
    } catch {
      state.failures = min(5, state.failures + 1)
      var delay = min(86_400, 3600 << (state.failures - 1))
      switch error {
      case LSEFailure.limited(let seconds):
        state.limitedUntil = now + max(60, min(seconds, Self.week * 2))
        delay = max(60, state.limitedUntil - now)
      case LSECacheError.interrupted: delay = 3600
      case LSEFailure.key, LSEFailure.access: delay = 86_400
      default: break
      }
      state.next = now + delay
      state.status = Self.message(error)
    }
    try save(state)
  }
}
