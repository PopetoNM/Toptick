import Foundation
import Darwin

/// A read-only archive explicitly placed inside the personal profile. Nothing
/// in a renderer request selects a filesystem path or a different profile.
struct ReplayArchive: Sendable {
  let root: URL
  static let markets: Set<String> = [
    "EURUSD", "GBPJPY", "GBPUSD", "USDJPY", "AUDUSD", "NZDUSD", "EURGBP", "BTCUSDT",
  ]
  private var corrupt: CocoaError { CocoaError(.fileReadCorruptFile) }

  private func directory(_ url: URL) throws -> Bool {
    var info = stat()
    if lstat(url.path, &info) != 0 {
      if errno == ENOENT { return false }
      throw corrupt
    }
    guard (info.st_mode & S_IFMT) == S_IFDIR else { throw corrupt }
    return true
  }

  private func read(_ parts: [String], limit: Int) throws -> Data {
    var fd = open(root.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
    guard fd >= 0 else { throw corrupt }
    defer { close(fd) }
    for (i, part) in parts.enumerated() {
      let flags = O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK
      let next = openat(fd, part, flags | (i == parts.count - 1 ? 0 : O_DIRECTORY))
      guard next >= 0 else { throw corrupt }
      close(fd)
      fd = next
    }
    var info = stat()
    guard fstat(fd, &info) == 0, (info.st_mode & S_IFMT) == S_IFREG,
      info.st_size > 0, info.st_size <= limit else { throw corrupt }
    let file = FileHandle(fileDescriptor: fd, closeOnDealloc: false)
    guard let bytes = try file.read(upToCount: Int(info.st_size)), bytes.count == info.st_size
    else { throw corrupt }
    return bytes
  }

  func index() throws -> [String: Any] {
    guard try directory(root) else { return [:] }
    var entries: [String: Any] = [:]
    for folder in ["History", "Markets"] {
      guard try directory(root.appendingPathComponent(folder)) else { continue }
      let raw = try read([folder, "index.json"], limit: 2 * 1024 * 1024)
      let allowed: Set<String> = folder == "History"
        ? ["MNQ-60", "MES-60", "MNQ-1", "MES-1"] : Set(Self.markets.map { $0 + "-60" })
      guard let table = try JSONSerialization.jsonObject(with: raw) as? [String: Any],
        Set(table.keys).isSubset(of: allowed) else { throw corrupt }
      entries.merge(table) { first, _ in first }
    }
    return entries
  }

  func bytes(_ key: String, day: Int? = nil) throws -> Data {
    let symbol = String(key.prefix { $0 != "-" })
    let extra = Self.markets.contains(symbol)
    guard extra || symbol == "MNQ" || symbol == "MES" else { throw corrupt }
    let folder = extra ? "Markets" : "History"
    if let day {
      guard (17500...22000).contains(day),
        key == symbol + "-60" || (!extra && key == symbol + "-1") || key == "BTCUSDT-takers"
      else { throw corrupt }
      let size = (key.hasSuffix("-1") ? 86400 : 1440) * (extra ? 28 : 24)
      return try read([folder, key, "\(day).z"], limit: size + 4096)
    }
    guard key == symbol + "-3600" else { throw corrupt }
    return try read([folder, key + ".bin"], limit: 4194304)
  }
}
