import Foundation
import CryptoKit

private let header = "\"time\",\"open\",\"high\",\"low\",\"close\",\"volume\",\"trades\"\r\n"
private let first = "\"2019-05-05 22:00:00\",7500,7501,7499,7500.25,8,2"
private let second = "\"2019-05-05 22:00:03\",7500.25,7502,7500,7501.75,3,2"

private final class Export: URLProtocol, @unchecked Sendable {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}
  override func startLoading() {
    let url = request.url!
    precondition(url.host == "download.londonstrategicedge.com" && url.path == "/v3/export")
    let q = Dictionary(uniqueKeysWithValues:
      URLComponents(url: url, resolvingAgainstBaseURL: false)!.queryItems!.map { ($0.name,$0.value!) })
    precondition(request.value(forHTTPHeaderField:"X-API-Key") == "offline-test")
    precondition(!url.absoluteString.contains("offline-test") && q["market"] == "futures")
    precondition(q["timeframe"] == "1s" && q["data"] == "candles" && q["adjusted"] == "0")
    var status = 200
    var rows = [first, second, "\"2019-05-06 13:30:01\",7501,7501,7501,7501,0,0"]
    switch q["from"] {
    case "2019-05-05T04:00:00Z":
      precondition(q["symbol"] == "MICRONASDAQ100" && q["to"] == "2019-05-12T04:00:00Z")
    case "2026-12-20T05:00:00Z":
      precondition(q["symbol"] == "MICROSP500" && q["to"] == "2026-12-21T17:00:00Z")
      rows = ["\"2026-12-21 16:59:59\",6000,6001,5999,6000,15,3"]
    case "2026-03-08T05:00:00Z":
      precondition(q["to"] == "2026-03-15T04:00:00Z")
      status = 404
    case "2026-11-01T04:00:00Z":
      precondition(q["to"] == "2026-11-08T05:00:00Z")
      rows = [first] // Outside this week
    default: fatalError("unexpected date")
    }
    let csv = header + rows.joined(separator:"\r\n") + "\r\n"
    let bytes = Data((status == 200 ? csv : #"{"code":"data-unavailable"}"#).utf8)
    let digest = SHA256.hash(data:bytes).map { String(format:"%02x",$0) }.joined()
    let response = HTTPURLResponse(url:url,statusCode:status,httpVersion:nil,headerFields:[
      "Content-Type":"text/csv", "Content-Length":String(bytes.count),
      "X-Export-Rows":String(rows.count), "X-Lse3-Adjusted":"0", "X-Checksum-Sha256":digest])!
    client!.urlProtocol(self,didReceive:response,cacheStoragePolicy:.notAllowed)
    client!.urlProtocol(self,didLoad:bytes)
    client!.urlProtocolDidFinishLoading(self)
  }
}

@main
struct LSEMicroTests {
  static func main() async throws {
    let root = URL(fileURLWithPath:CommandLine.arguments[1])
    let store = LSEMicro(directory:root)
    let client = LSEClient(key:"offline-test",protocolClass:Export.self)
    let week = LSEMicro.first
    let time = Int32(week * 86400 + 18 * 3600)
    let page = try await store.fetch("MNQ",week:week,client:client)
    precondition(page.days.count == 2 && page.days[0].first == time && page.days[0].last == time+3)
    let end = try await store.fetch("MES",week:LSEMicro.sunday(LSEMicro.last),client:client)
    precondition(end.days.last!.last == LSEMicro.last * 86400 + 43199)
    let again = LSEMicro(directory:root)
    let cached = try await again.fetch("MNQ",week:week,client:LSEClient(key:""))
    precondition(cached.days.count == 2)
    func values(_ step:Int) throws -> [Int32] {
      try again.read("MNQ",days:[week],step:step).withUnsafeBytes { Array($0.bindMemory(to:Int32.self)) }
    }
    let bars = try values(1), minutes = try values(60)
    precondition(bars == [time,750000,750100,749900,750025,8,time+3,750025,750200,750000,750175,3])
    precondition(minutes == [time,750000,750200,749900,750175,11])
    for (date,issue) in [("2026-03-08",LSEFailure.missing),("2026-11-01",.invalid)] {
      let day = LSEClient.timestamp(date)!.seconds/86400
      do { _ = try await store.fetch("MNQ",week:day,client:client); fatalError("incorrectly saved") }
      catch let error as LSEFailure { precondition(error == issue) }
    }
    let list = try again.list()
    let files = try FileManager.default.contentsOfDirectory(atPath:root.path)
    precondition(list.count == 2 && files.count == 2)
    for invalid in [first,second.replacingOccurrences(of:"7502",with:"7500"),
      second.replacingOccurrences(of:",3,2",with:",3.001,2"),
      second.replacingOccurrences(of:"7501.75",with:"7501.76"),
      second.replacingOccurrences(of:"22:00:03",with:"22:00:03.5")] {
      let csv = Data((header + first + "\n" + invalid).utf8)
      let result = try? LSEMicro.parse(csv,rows:2,range:LSEClock.bounds(week),tmp:root)
      precondition(result == nil)
    }
    let file = LSEDay.location(root.appendingPathComponent("MNQ-18021"),week,.bars)
    try Data("damaged".utf8).write(to:file)
    precondition((try? values(1)) == nil)
    precondition((try? values(60)) == minutes)
    print("PASS LSE personal micro exports, exact ET and DST bounds, volume, offline cache, gaps and invalid data")
  }
}
