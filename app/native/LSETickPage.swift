import Foundation
import CryptoKit
import Compression

// A partition is one New York *calendar* day, matching the chart's day keys.
// Fetch bounds are half-open in UTC, including on 23/25-hour DST days.
enum LSEClock {
  static let zone = TimeZone(identifier: "America/New_York")!
  static let day = 86_400

  static func wall(_ time: Int) -> Int {
    time + zone.secondsFromGMT(for: Date(timeIntervalSince1970: Double(time)))
  }

  static func bounds(_ number: Int) -> Range<Int> {
    func midnight(_ d: Int) -> Int {
      let noon = d * day + 12 * 3600
      var calendar = Calendar(identifier: .gregorian)
      calendar.timeZone = zone
      return Int(calendar.startOfDay(for: Date(timeIntervalSince1970: Double(noon))).timeIntervalSince1970)
    }
    return midnight(number)..<midnight(number + 1)
  }

  static func date(_ d: Int) -> String {
    String(Date(timeIntervalSince1970: Double(d * day)).ISO8601Format().prefix(10))
  }
}

enum LSECacheError: Error {
  case damaged, capacity, storage, unsupported, stale, interrupted
}

// Each completed day is immutable. A checksum covers the exact compressed
// bytes. Decode into a fixed-size buffer, never a length supplied by the file.
struct LSEBlob: Codable {
  let count: Int
  let digest: Data

  init(values: [Int32], path: URL) throws {
    let source = values.withUnsafeBytes { Data($0) }
    let encoded = try (source as NSData).compressed(using: .lzfse) as Data
    count = source.count
    digest = Data(SHA256.hash(data: encoded))
    try encoded.write(to: path, options: .atomic)
  }

  func read(_ path: URL, max: Int) throws -> Data {
    guard count > 0, count <= max, let encoded = try? Data(contentsOf: path, options: .mappedIfSafe),
      !encoded.isEmpty, encoded.count <= count + 65_536,
      digest == Data(SHA256.hash(data: encoded)) else { throw LSECacheError.damaged }
    var decoded = Data(count: count)
    let size = decoded.withUnsafeMutableBytes { out in
      encoded.withUnsafeBytes { src in
        compression_decode_buffer(out.bindMemory(to: UInt8.self).baseAddress!, count,
          src.bindMemory(to: UInt8.self).baseAddress!, encoded.count, nil, COMPRESSION_LZFSE)
      }
    }
    guard size == count else { throw LSECacheError.damaged }
    return decoded
  }
}

struct LSEDay: Codable {
  let first: Int
  let last: Int
  let tape: LSEBlob
  let bars: LSEBlob
  let minutes: LSEBlob

  enum Series: String { case tape, bars, minutes }

  static func location(_ directory: URL, _ day: Int, _ series: Series) -> URL {
    directory.appendingPathComponent("\(day).\(series.rawValue)")
  }

  func read(_ series: Series, day: Int, directory: URL) throws -> Data {
    let file = Self.location(directory, day, series)
    switch series {
    case .tape: return try tape.read(file, max: LSETickPage.limit * 16)
    case .bars: return try bars.read(file, max: 86_400 * 24)
    case .minutes: return try minutes.read(file, max: 1440 * 24)
    }
  }
}

struct LSEFields {
  let bytes: UnsafeBufferPointer<UInt8>
  private(set) var cursor: Int
  init(_ bytes: UnsafeBufferPointer<UInt8>) {
    self.bytes = bytes
    cursor = bytes.starts(with: [239,187,191]) ? 3 : 0
  }
  mutating func field(_ last: Bool) throws -> Slice<UnsafeBufferPointer<UInt8>> {
    let a = cursor
    while cursor < bytes.count && bytes[cursor] != 44 && bytes[cursor] != 10 { cursor += 1 }
    guard cursor > a, last == (cursor == bytes.count || bytes[cursor] == 10) else {
      throw LSEFailure.invalid
    }
    var result = bytes[a..<cursor]
    if cursor < bytes.count { cursor += 1 }
    if result.last == 13 { result = result.dropLast() }
    if result.first == 34 && result.last == 34 { result = result.dropFirst().dropLast() }
    return result
  }
  mutating func number(_ last: Bool, places: Int, zero: Bool = false) throws -> Int32 {
    let part = try field(last)
    var value = 0, scale = places, dot = false, digits = 0
    for c in part {
      if c == 46 && !dot && digits > 0 { dot = true; continue }
      guard c >= 48, c <= 57 else { throw LSEFailure.invalid }
      if dot && scale == 0 {
        guard c == 48 else { throw LSECacheError.unsupported }
      } else {
        if dot { scale -= 1 }
        value = value * 10 + Int(c - 48)
        guard value <= Int32.max else { throw LSEFailure.invalid }
      }
      digits += 1
    }
    while scale > 0 { value *= 10; scale -= 1 }
    guard digits > 0, (zero || value > 0), value <= Int32.max else { throw LSEFailure.invalid }
    return Int32(value)
  }
}

struct LSETickPage {
  static let limit = 6_000_000
  private(set) var ticks = [Int32]()
  private(set) var bars = [Int32]()
  private(set) var minutes = [Int32]()

  private static func add(_ a: inout [Int32], _ t: Int32, _ p: Int32, _ size: Int32) throws {
    let n = a.count
    if n == 0 || a[n-6] != t {
      a.append(contentsOf: [t, p, p, p, p, size])
      return
    }
    guard a[n-1] <= Int32.max - size else { throw LSEFailure.invalid }
    a[n-4] = max(p, a[n-4])
    a[n-3] = min(p, a[n-3])
    a[n-2] = p
    a[n-1] += size
  }

  // The documented schema is time,price,size,kind. Accept quoted scalars and
  // decimal sizes like 2.0, but never round off-grid prices or fractional lots.
  mutating func append(_ csv: Data, rows: Int, range: Range<Int>) throws {
    if rows == 0 && csv.isEmpty { return }
    guard rows > 0, rows <= Self.limit - ticks.count/4 else { throw LSECacheError.unsupported }
    let start = ticks.count
    ticks.reserveCapacity(start + 4 * rows)
    try csv.withUnsafeBytes { raw in
      let bytes = raw.bindMemory(to: UInt8.self)
      var reader = LSEFields(bytes)
      for title in ["time", "price", "size", "kind"] {
        guard try reader.field(title == "kind").elementsEqual(title.utf8) else { throw LSEFailure.invalid }
      }
      var prefix = bytes[0..<0], second = 0, wall = 0
      while reader.cursor < bytes.count {
        let time = try reader.field(false)
        guard time.count >= 19 else { throw LSEFailure.invalid }
        if !time.prefix(19).elementsEqual(prefix) {
          prefix = time.prefix(19)
          guard let stamp = LSEClient.timestamp(String(decoding: prefix, as: UTF8.self)),
            range.contains(stamp.seconds) else { throw LSEFailure.invalid }
          second = stamp.seconds
          wall = LSEClock.wall(second)
          guard wall > 0 && wall <= Int32.max else { throw LSEFailure.invalid }
        }
        var fraction = time.dropFirst(19)
        if fraction.last == 90 { fraction = fraction.dropLast() }
        var ns: Int32 = 0
        if !fraction.isEmpty {
          guard fraction.first == 46 && (2...10).contains(fraction.count) else { throw LSEFailure.invalid }
          for c in fraction.dropFirst() {
            guard c >= 48 && c <= 57 else { throw LSEFailure.invalid }
            ns = ns * 10 + Int32(c - 48)
          }
          for _ in fraction.count..<10 { ns *= 10 }
        }
        let price = try reader.number(false, places: 2)
        let size = try reader.number(false, places: 0)
        let kind = try reader.field(true)
        guard price % 25 == 0, kind.elementsEqual("trade".utf8) else { throw LSECacheError.unsupported }
        let t = Int32(wall)
        if ticks.count > 0 {
          let prev = ticks.count - 4
          guard t > ticks[prev] || (t == ticks[prev] && ns >= ticks[prev+1]) else {
            throw LSEFailure.invalid
          }
        }
        guard ticks.count - start < rows * 4 else { throw LSEFailure.invalid }
        // Identical prints are legitimate. The file order breaks ties.
        ticks.append(contentsOf: [t, ns, price, size])
        try Self.add(&bars, t, price, size)
        try Self.add(&minutes, t - t % 60, price, size)
      }
      guard ticks.count - start == rows * 4 else { throw LSEFailure.invalid }
    }
  }

  func store(day: Int, directory: URL) throws -> LSEDay {
    guard let first = bars.first, let last = bars.dropLast(5).last,
      Int(first) / 86400 == day && Int(last) / 86400 == day else { throw LSEFailure.invalid }
    return try LSEDay(first: Int(first), last: Int(last),
      tape: LSEBlob(values: ticks, path: LSEDay.location(directory, day, .tape)),
      bars: LSEBlob(values: bars, path: LSEDay.location(directory, day, .bars)),
      minutes: LSEBlob(values: minutes, path: LSEDay.location(directory, day, .minutes)))
  }
}
