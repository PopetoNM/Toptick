import Foundation
@main struct Seed {
 static func main() throws {
   let stamp = ISO8601DateFormatter()
   let root = URL(fileURLWithPath:CommandLine.arguments[1])
   let week = 18021
   for (symbol,px) in [("MNQ",7500),("MES",2950)] {
     let folder = root.appendingPathComponent("\(symbol)-\(week)")
     try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
     var csv="time,open,high,low,close,volume,trades\n"
     let t = Int(Date(timeIntervalSince1970:Double(week+1)*86400+48540).timeIntervalSince1970)
     for i in 0..<600 {
       let p=px+i%10
       let date=stamp.string(from:Date(timeIntervalSince1970:Double(t+i)))
       csv+="\(date),\(p),\(p+1),\(p-1),\(p).25,\(100+i),5\n"
     }
     let pages = try LSEMicro.parse(Data(csv.utf8),rows:600,range:LSEClock.bounds(week+1),tmp:folder)
     let block = LSEMicro.Block(symbol:symbol,week:week,days:pages)
     try JSONEncoder().encode(block).write(to:folder.appendingPathComponent("index.json"))
   }
 }
}
