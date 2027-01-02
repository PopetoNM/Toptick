import Foundation
final class CalendarMock: URLProtocol, @unchecked Sendable {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest {request}
  override func stopLoading() {}
  override func startLoading() {
    precondition(request.url!.absoluteString == "https://download.londonstrategicedge.com/v3/reference/export?dataset=economic_calendar&country=US&from=2019-01-01&to=2027-01-01&format=csv")
    let key = request.value(forHTTPHeaderField:"X-API-Key")!
    let csv = """
    id,date,time,datetime,region_code,event,period_hint,actual,previous,consensus,forecast
    10,2026-07-02,12:30 PM,2026-07-02 12:30:00,US,Test CPI,,2%,1%,3%,4%
    11,2026-12-30,Tentative,\\N,US,Test,,1,,,2
    12,2026-12-31,01:30 PM,2026-12-31 13:30:00,US,Claim,,1,,,2
    13,2027-01-01,11:30 PM,2027-01-01 23:30:00,US,Future,,2,,,
    """
    let bytes = Data(csv.utf8)
    let reply = HTTPURLResponse(url:request.url!,statusCode:key == "limit" ? 429 : 200,httpVersion:"HTTP/1.1",
      headerFields:["Content-Type":"text/csv","x-export-rows":key == "bad" ? "7" : "4","Retry-After":"123"])!
    client!.urlProtocol(self,didReceive:reply,cacheStoragePolicy:.notAllowed)
    client!.urlProtocol(self,didLoad:bytes)
    client!.urlProtocolDidFinishLoading(self)
  }
}
@main struct CalendarTests {
  static func main() async throws {
    let file = URL(fileURLWithPath:"windows/calendar.cjs")
    let cfg = URLSessionConfiguration.ephemeral
    cfg.protocolClasses = [CalendarMock.self]
    let now = ISO8601DateFormatter().date(from:"2027-01-01T22:00:00Z")!
    let data = try await PersonalCalendar.download(now:now,key:"mock",script:file,configuration:cfg)
    precondition(data.count == 3 && data[0]["forecast"] as? String == "3%" && data[0]["time"] as? String == "08:30")
    precondition(data[1]["time"] is NSNull && data[2]["time"] as? String == "08:30")
    do { _ = try await PersonalCalendar.download(now:now,key:"limit",script:file,configuration:cfg); fatalError() }
    catch LSEFailure.limited(let seconds) { precondition(seconds == 123) }
    do { _ = try await PersonalCalendar.download(now:now,key:"bad",script:file,configuration:cfg); fatalError() }
    catch PersonalCalendar.Problem.invalid {}
    print("PASS Mac calendar request, Eastern winter and summer, consensus, missing time, future, quota, truncated download")
  }
}
