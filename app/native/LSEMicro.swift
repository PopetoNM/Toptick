import Foundation

// A completed export is a Sunday-to-Saturday block in New York wall time.
// Its index and immutable day files become visible together via a directory rename.
struct LSEMicro: Sendable {
  let directory: URL
  static let first = 18021, last = 20808 // 5 May 2019 through noon 21 Dec 2026 ET
  static func sunday(_ day: Int) -> Int { day - (day - first) % 7 }

  struct Page: Codable {
    let day, first, last: Int
    let bars, minutes: LSEBlob
  }
  struct Block: Codable {
    let symbol: String
    let week: Int
    let days: [Page]

    var summary: [String:Any] {
      ["symbol":symbol, "week":week,
       "days":days.map { [$0.day, $0.first, $0.last, $0.bars.count/24, $0.minutes.count/24] }]
    }
  }

  private func location(_ symbol: String, _ week: Int) throws -> URL {
    guard ["MNQ","MES"].contains(symbol), (Self.first...Self.last).contains(week),
      Self.sunday(week) == week else { throw LSEFailure.invalid }
    return directory.appendingPathComponent("\(symbol)-\(week)")
  }
  private func load(_ symbol: String, _ week: Int) throws -> Block {
    let path = try location(symbol,week).appendingPathComponent("index.json")
    let data = try Data(contentsOf: path)
    guard data.count < 12000, let block = try? JSONDecoder().decode(Block.self,from:data),
      block.symbol == symbol, block.week == week, (1...7).contains(block.days.count)
    else { throw LSECacheError.damaged }
    return block
  }

  func list() throws -> [[String:Any]] {
    let fm = FileManager.default
    if !fm.fileExists(atPath:directory.path) { return [] }
    var pages = [[String:Any]]()
    for name in try fm.contentsOfDirectory(atPath: directory.path) {
      let parts = name.split(separator:"-")
      if parts.count == 2, ["MNQ","MES"].contains(parts[0]), let week = Int(parts[1]) {
        pages.append(try load(String(parts[0]),week).summary)
      }
    }
    return pages
  }

  func read(_ symbol: String, days: [Int], step: Int) throws -> Data {
    guard [1,60].contains(step), (1...(step == 1 ? 12 : 160)).contains(days.count),
      days == Set(days).sorted() else { throw LSEFailure.invalid }
    var output = Data()
    var block: Block?
    for day in days {
      guard (Self.first...Self.last).contains(day) else { throw LSEFailure.invalid }
      let week = Self.sunday(day)
      if block?.week != week { block = try load(symbol,week) }
      guard let p = block?.days.first(where: { $0.day == day }) else { throw LSECacheError.damaged }
      let base = try location(symbol,week)
      let path = LSEDay.location(base,day,step == 1 ? .bars : .minutes)
      output.append(try (step == 1 ? p.bars : p.minutes).read(path,max:86400/step*24))
    }
    return output
  }

  func fetch(_ symbol: String, week: Int, client: LSEClient) async throws -> Block {
    let dest = try location(symbol,week)
    let fm = FileManager.default
    if fm.fileExists(atPath:dest.path) { return try load(symbol,week) }
    try fm.createDirectory(at:directory,withIntermediateDirectories:true)
    guard let free = try directory.resourceValues(forKeys:[.volumeAvailableCapacityKey]).volumeAvailableCapacity,
      free > 1_600_000_000 else { throw LSECacheError.capacity }
    let from = LSEClock.bounds(week).lowerBound
    let to = week+7 > Self.last ? LSEClock.bounds(Self.last).lowerBound + 43200 : LSEClock.bounds(week+7).lowerBound
    let range = from..<to
    let file = try await client.microCandles(symbol:symbol,range:range)
    let tmp = directory.appendingPathComponent(".part-" + UUID().uuidString)
    try fm.createDirectory(at:tmp,withIntermediateDirectories:false)
    defer { try? fm.removeItem(at:tmp) }
    let days = try Self.parse(file.csv, rows:file.rows, range:range, tmp:tmp)
    let block = Block(symbol:symbol,week:week,days:days)
    try JSONEncoder().encode(block).write(to:tmp.appendingPathComponent("index.json"),options:.atomic)
    try fm.moveItem(at:tmp,to:dest)
    return block
  }

  static func parse(_ csv: Data, rows: Int, range: Range<Int>, tmp: URL) throws -> [Page] {
    guard rows > 0 && rows <= range.count else { throw LSEFailure.invalid }
    var pages = [Page](), bars = [Int32](), minutes = [Int32]()
    func flush() throws {
      guard let first = bars.first else { return }
      let day = Int(first)/86400
      pages.append(try Page(day:day, first:Int(first), last:Int(bars[bars.count-6]),
        bars:LSEBlob(values:bars,path:LSEDay.location(tmp,day,.bars)),
        minutes:LSEBlob(values:minutes,path:LSEDay.location(tmp,day,.minutes))))
      bars.removeAll(keepingCapacity:true)
      minutes.removeAll(keepingCapacity:true)
    }
    try csv.withUnsafeBytes { raw in
      let bytes = raw.bindMemory(to:UInt8.self)
      var reader = LSEFields(bytes)
      for title in ["time","open","high","low","close","volume","trades"] {
        guard try reader.field(title == "trades").elementsEqual(title.utf8) else { throw LSEFailure.invalid }
      }
      var prev = 0
      for _ in 0..<rows {
        let stamp = try reader.field(false)
        guard stamp.count >= 19, let t = LSEClient.timestamp(String(decoding:stamp,as:UTF8.self)),
          t.nanoseconds == 0, range.contains(t.seconds) else { throw LSEFailure.invalid }
        let wall = LSEClock.wall(t.seconds)
        guard wall > prev, wall <= Int32.max else { throw LSEFailure.invalid }
        if wall/86400 != prev/86400 { try flush() }
        prev = wall
        let time = Int32(wall)
        let o = try reader.number(false,places:2), h = try reader.number(false,places:2)
        let l = try reader.number(false,places:2), c = try reader.number(false,places:2)
        let v = try reader.number(false,places:0,zero:true)
        _ = try reader.number(true,places:0,zero:true)
        guard l <= min(o,c), h >= max(o,c), [o,h,l,c].allSatisfy({ $0%25 == 0 })
        else { throw LSEFailure.invalid }
        bars.append(contentsOf:[time,o,h,l,c,v])
        let start = time-time%60, n = minutes.count
        if n == 0 || minutes[n-6] != start {
          minutes.append(contentsOf:[start,o,h,l,c,v])
        } else {
          guard minutes[n-1] <= Int32.max-v else { throw LSEFailure.invalid }
          minutes[n-4] = max(minutes[n-4],h)
          minutes[n-3] = min(minutes[n-3],l)
          minutes[n-2] = c
          minutes[n-1] += v
        }
      }
      guard reader.cursor == bytes.count else { throw LSEFailure.invalid }
    }
    try flush()
    return pages
  }
}
