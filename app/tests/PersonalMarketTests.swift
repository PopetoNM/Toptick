import Foundation

// swiftc native/TradeFiles.swift tests/PersonalMarketTests.swift -o <isolated executable>
@main
struct PersonalMarketTests {
  static func main() throws {
    let fm = FileManager.default
    let root = URL(fileURLWithPath: fm.currentDirectoryPath)
      .appendingPathComponent(".personal-" + UUID().uuidString)
    defer { try? fm.removeItem(at: root) }
    func call(_ action: String, _ args: [String:String] = [:]) throws -> String {
      let request = ["symbol":"BTCUSDT", "action":action].merging(args) { _, rhs in rhs }
      return try PersonalMarketFiles.handle(request,root:root)
    }
    let empty = try call("marketIndex")
    precondition(empty.isEmpty)
    let binary = Data(repeating: 3, count: 40).base64EncodedString()
    let page = try call("marketWrite",["value":binary])
    let hours = try call("marketWrite",["value":Data(repeating: 1,count:28).base64EncodedString()])
    let index = """
      {"version":1,"symbol":"BTCUSDT","pages":{"0":{"id":"\(page)","size":40}},
       "days":{"0":[60,60,1]},"hours":{"id":"\(hours)","size":28}}
      """
    let commit = ["value":index, "previous":""]
    let _ = try call("marketCommit",commit)
    precondition((try? call("marketCommit",commit)) == nil)
    precondition((try? call("marketIndex",["symbol":"../NQ"])) == nil)
    precondition((try? call("marketRead",["id":"../x"])) == nil)
    let aborted = try call("marketWrite",["value":binary])
    let _ = try call("marketClean",["value":"[\"\(page)\",\"\(hours)\",\"\(aborted)\"]"])
    precondition((try? call("marketRead",["id":aborted])) == nil)
    let restored = try call("marketIndex")
    let price = try call("marketRead",["id":page])
    precondition(restored == index && price == binary)
    print("Personal market page storage and atomic index checks passed")
  }
}
