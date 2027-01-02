// Interpret the storage code without starting AppKit or opening the app's sandbox.
// { sed '/^@main$/,$d' native/App.swift; cat tests/SessionStoreTests.swift; } | swift -
import Foundation

private func checkSessionStore() throws {
  let fm = FileManager.default
  let root = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
  defer { try? fm.removeItem(at: root) }
  let current = root.appendingPathComponent("sessions.json")
  let backup = root.appendingPathComponent("previous.json")
  let legacy: [String: Any] = [
    "id": "a", "source": "pair-60", "name": "London ⏱", "at": 1_796_635_740, "base": 60,
    "active": "MNQ", "tf": ["MNQ": 60, "MES": 180], "drawings": [],
    "account": ["trades": [], "r": ["cash": 25000]] as [String: Any],
  ]
  func snapshot(_ item: [String: Any], deleted: Any = []) throws -> Data {
    try JSONSerialization.data(withJSONObject: ["items": [item], "last": "a", "deleted": deleted])
  }
  func bytes(_ url: URL) -> Data { try! Data(contentsOf: url) }
  var store = SessionStore(root)
  let first = try snapshot(legacy)
  try store.save(first)
  for i in 2...5 {
    var changed = legacy
    changed["notes"] = "Edit \(i)"
    try store.save(snapshot(changed))
  }
  let latest = bytes(current)
  precondition(bytes(backup) == first && latest != first)
  var broken = [try snapshot(legacy, deleted: [NSNull()]), try snapshot(legacy, deleted: [:])]
  for field in ["source", "at", "account"] {
    var invalid = legacy
    invalid[field] = field == "at" ? NSNull() : nil
    broken.append(try snapshot(invalid))
  }
  for invalid in broken {
    try invalid.write(to: current)
    var restored = SessionStore(root)
    precondition(!restored.readOnly && restored.initial == first)
    do {
      try restored.save(invalid)
      preconditionFailure("Accepted an invalid replay")
    } catch {}
    precondition(bytes(current) == invalid)
    try restored.save(latest)
    precondition(bytes(backup) == first && bytes(current) == latest)
  }
  for target in [current, backup] {
    let before = target == current ? latest : Data("{".utf8)
    try before.write(to: current)
    var busy = true
    let retry = SessionStore(root) { path in
      if path == target && busy {
        busy = false
        throw POSIXError(.EBUSY)
      }
      return try Data(contentsOf: path)
    }
    precondition(!busy && !retry.readOnly && retry.initial == (target == current ? latest : first))
    var locked = SessionStore(root) { path in
      if path == target { throw POSIXError(.EBUSY) }
      return try Data(contentsOf: path)
    }
    precondition(locked.readOnly && locked.initial == nil)
    do {
      try locked.save(first)
      preconditionFailure("Wrote to a locked store")
    } catch {}
    precondition(bytes(current) == before && bytes(backup) == first)
  }
  try fm.removeItem(at: current)
  precondition(SessionStore(root).initial == first)
  try Data("{".utf8).write(to: backup)
  precondition(SessionStore(root).readOnly)
  print("PASS native session recovery, validation, first launch and locked snapshots")
}

try checkSessionStore()
