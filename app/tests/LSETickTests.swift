import Foundation

private func unix(_ stamp: String) -> Int { LSEClient.timestamp(stamp)!.seconds }
private let date = unix("2026-12-23 13:00:00")
private let day = 86_400
private let header = "time,price,size,kind\r\n"
private let first = unix("2026-12-15") / day

private actor Fixture: LSETickSource {
  var newest = date - day
  var ranges = [Range<Int>]()
  var failure: Int?
  var split = false
  var empty: Int?
  var faulty: Int?

  func configure(fail: Int? = nil, tooWide: Bool = false, missing: Int? = nil, corrupt: Int? = nil, offset: Int = 0) {
    failure = fail
    split = tooWide
    empty = missing
    faulty = corrupt
    newest = date - day + offset
  }
  func latest() async throws -> Int { newest }
  func ticks(from: Int, to: Int) async throws -> (csv: Data, rows: Int) {
    let n = LSEClock.wall(from) / day
    ranges.append(from..<to)
    if n == failure { throw LSEFailure.limited(7200) }
    if split && to - from > 50000 { throw LSEFailure.tooWide }
    if n == empty { return (Data(),0) }
    let stamp = LSEClock.date(n)
    let hour = (n+4)%7 == 0 ? 23 : 14
    var csv = header, count = 0
    for i in 0..<120 {
      let ts = String(format: "%@ %02d:%02d:%02d",stamp,hour,30+i/60,i%60)
      guard (from..<to).contains(unix(ts)) else { continue }
      let p = 20000+i%5
      csv += "\(ts).000000001,\(p).25,2,trade\n\(ts).000000001,\(p).25,2,trade\n\(ts).9,\(p).50,3.00,trade\n"
      count += 3
    }
    if count == 0 {return (Data(),0)}
    return (Data(csv.utf8), n == faulty ? count+1 : count)
  }
}
private func require(_ value: Bool, _ why: String) {
  precondition(value,why)
  print("ok",why)
}
@main struct Tests {
  static func main() async throws {
    let path = URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
    let client = Fixture()
    let store = LSETickStore(directory:path,capacity:{ _ in 5_000_000_000 })
    if CommandLine.arguments.contains("--fixture") {
      guard path.lastPathComponent == "LSE-NASDAQ100",
        path.deletingLastPathComponent().deletingLastPathComponent().lastPathComponent == "Micro Replay Tick QA"
        else { fatalError("Only write into the isolated QA folder") }
      try await store.refresh(client,now:date,force:true)
      require(try store.snapshot()["ticks"] as? Int == 2160,"isolated replay fixture")
      return
    }
    require(LSEClock.bounds(unix("2026-03-08")/day).count == 23*3600,"DST spring")
    require(LSEClock.bounds(unix("2026-11-01")/day).count == 25*3600,"DST autumn")
    let range = LSEClock.bounds(first)
    let ts = "2026-12-15 14:30:00"
    var example = LSETickPage()
    try example.append(Data((header + "\"\(ts).123456789Z\",20000.00,2.0,trade\r\n\(ts).2,20000.25,1,trade").utf8),rows:2,range:range)
    require(example.ticks[1] == 123456789 && example.ticks[5] == 200000000,"nanoseconds preserved")
    for bad in ["\(ts),20000.1,2,trade", "\(ts),20000,0.5,trade", "\(ts),20000,0,trade",
      "\(ts),20000,20,quote","\(ts).1111111111,20000,1,trade","2026-12-15 04:59:59,20000,1,trade",
      "2026-12-16 05:00:00,20000,1,trade","\(ts),20000,200000000000,trade",
      "\(ts).1,20000,1,trade\n\(ts).01,20001,3,trade"] {
      var page = LSETickPage()
      do {
        try page.append(Data((header + bad).utf8),rows:bad.contains("\n") ? 2 : 1,range:range)
        fatalError("Accepted invalid event")
      } catch {}
    }
    require(true,"malformed, unordered, wrong day, type, price, quantity rejected")
    await client.configure(fail:first+1,tooWide:true)
    try await store.refresh(client,now:date,force:false)
    require(try store.snapshot()["ticks"] as? Int == 360,"split export commits only first complete day")
    let count = await client.ranges.count
    try await store.refresh(client,now:date+7199,force:true)
    require(await client.ranges.count == count,"manual requests respect rate limit")
    await client.configure(missing:first+2)
    try await store.refresh(client,now:date+7200,force:false)
    require(try store.snapshot()["ticks"] as? Int == 5*360,"resume with a genuine empty day")
    require(try store.snapshot()["empty"] as? [Int] == [first+2],"no fabricated ticks")
    let a = try store.read(.tape,days:[first])
    let b = try store.read(.bars,days:[first])
    let m = try store.read(.minutes,days:[first])
    require(a.count == 360*16 && b.count == 120*24 && m.count == 2*24,"trade, second and minute page sizes")
    let t = Int32(first*day + 34200)
    require(a.prefix(16)==a[16..<32],"legitimate duplicates retained")
    require(b.withUnsafeBytes { Array($0.bindMemory(to:Int32.self).prefix(6)) } == [t,2000025,2000050,2000025,2000050,7],"ET candle")
    require(m.withUnsafeBytes { Array($0.bindMemory(to:Int32.self).prefix(6)) } == [t,2000025,2000450,2000025,2000450,420],"minute OHLCV")
    let calls = await client.ranges.count
    let reloaded = LSETickStore(directory:path,capacity:{_ in 5_000_000_000})
    try await reloaded.refresh(client,now:date+7200+7*day-1,force:false)
    require(await client.ranges.count == calls,"weekly cadence after restart")
    await client.configure(offset:7*day)
    try await reloaded.refresh(client,now:date+7200+7*day,force:false)
    require(try reloaded.snapshot()["ticks"] as? Int == 12*360,"weekly catchup and delayed day recovered")
    try await reloaded.refresh(client,now:date+7200+7*day,force:true)
    require(try reloaded.snapshot()["ticks"] as? Int == 12*360,"idempotent repeat sync")
    await client.configure(corrupt:first+14,offset:14*day)
    try await reloaded.refresh(client,now:date+7200+14*day,force:false)
    require(try reloaded.snapshot()["ticks"] as? Int == 12*360,"incomplete download discarded")
    let small = LSETickStore(directory:path,capacity:{_ in 400_000_000})
    try await small.refresh(client,now:date+7200+15*day,force:true)
    require((try small.snapshot()["status"] as? String)?.contains("1.5 GB") == true,"low disk guard")
    require(try small.read(.tape,days:[first]) == a,"offline archive intact")
    try Data([1]).write(to:LSEDay.location(path,first,.tape))
    do { _ = try reloaded.read(.tape,days:[first]); fatalError("Corruption ignored") } catch LSECacheError.damaged {}
    require(true,"damaged pages rejected")
    let broken = path.appendingPathComponent("index-v1.json")
    let original = Data("{".utf8)
    try original.write(to: broken)
    let reply = reloaded.connectionSnapshot(now: date)
    require(reply["tickIssue"] as? Bool == true && reply["entry"] == nil &&
      reply["next"] as? Int == date + 3600, "connection survives damaged tick index")
    require(try Data(contentsOf: broken) == original, "preserve damaged index for recovery")
    print("PASS")
  }
}
