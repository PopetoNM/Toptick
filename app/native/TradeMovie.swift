import AppKit
import AVFoundation
import UniformTypeIdentifiers
import WebKit

private struct MovieError: LocalizedError {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

// Only the app's local main page can request a movie. Paths never come from the page.
// One frame in flight keeps memory bounded even for tall 1080 x 1920 clips.
@MainActor
final class TradeMovie: NSObject, WKScriptMessageHandlerWithReply {
  private var job: MovieJob?
  private var busy = false
  private let testFolder: URL?

  init(testFolder: URL?) { self.testFolder = testFolder }

  private func write(_ source: URL, image: Bool, window: NSWindow) async throws -> String {
    let ext = image ? "png" : "mp4"
    let destination: URL
    if let folder = testFolder {
      destination = folder.appendingPathComponent("trade-card." + ext)
    } else {
      let panel = NSSavePanel()
      panel.allowedContentTypes = [image ? .png : .mpeg4Movie]
      panel.nameFieldStringValue = "Toptick-trade." + ext
      panel.canCreateDirectories = true
      guard await panel.beginSheetModal(for: window) == .OK, let url = panel.url else {
        return "cancelled"
      }
      destination = url
    }
    let bytes = try Data(contentsOf: source, options: .mappedIfSafe)
    try bytes.write(to: destination, options: .atomic)
    return "saved"
  }

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler: @escaping (Any?, String?) -> Void
  ) {
    guard !busy, message.frameInfo.isMainFrame, let web = message.webView, let window = web.window,
      web.url?.isFileURL == true, let args = message.body as? [String: Any],
      let action = args["action"] as? String
    else { replyHandler(nil, "The video editor is busy or unavailable."); return }

    busy = true
    Task {
      do {
        let reply = try await handle(action, args, window)
        busy = false
        replyHandler(reply, nil)
      } catch {
        job = nil
        busy = false
        replyHandler(nil, error.localizedDescription)
      }
    }
  }

  private func handle(_ action: String, _ args: [String: Any], _ window: NSWindow) async throws -> String {
    func bytes(_ key: String, _ limit: Int) throws -> Data {
      guard let text = args[key] as? String, text.utf8.count <= limit,
        let data = Data(base64Encoded: text), !data.isEmpty
      else { throw MovieError("Invalid media or frame too large.") }
      return data
    }
    switch action {
    case "asset":
      // Read only packaged, unprivileged video-editor media. A page may request
      // one local leaf name, never a URL, user path or network resource.
      guard let section = args["folder"] as? String,
        ["garage-a", "garage-b", "soundtracks"].contains(section),
        let name = args["file"] as? String, name.count <= 100,
        name.range(of: #"^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(jpg|mp3)$"#, options: .regularExpression) != nil,
        let root = Bundle.main.resourceURL?.appendingPathComponent("Studio/media").appendingPathComponent(section)
      else { throw MovieError("Unknown media selection.") }
      let file = root.appendingPathComponent(name)
      let info = try file.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey])
      guard info.isRegularFile == true, info.isSymbolicLink == false, let size = info.fileSize, size < 8_000_000
      else { throw MovieError("Unavailable media.") }
      return try Data(contentsOf: file).base64EncodedString()
    case "begin":
      guard let width = args["width"] as? Int, let height = args["height"] as? Int,
        let seconds = args["seconds"] as? Int, [6, 9, 12].contains(seconds),
        [(1080, 1080), (1080, 1920), (1920, 1080)].contains(where: { $0 == (width, height) })
      else { throw MovieError("Unsupported movie dimensions.") }
      job = try MovieJob(width: width, height: height, seconds: seconds)
    case "frame":
      guard let job else { throw MovieError("No current export.") }
      try await job.append(try bytes("data", 8_000_000))
    case "finish":
      guard let movie = job else { throw MovieError("No current export.") }
      defer { job = nil }
      let audio = args["audio"] == nil ? nil : try bytes("audio", 50_000_000)
      let file = try await movie.finish(audio: audio)
      return try await write(file, image: false, window: window)
    case "cancel":
      job = nil
    case "image":
      let data = try bytes("data", 18_000_000)
      guard data.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]) else {
        throw MovieError("Invalid PNG.")
      }
      let source = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      defer { try? FileManager.default.removeItem(at: source) }
      try data.write(to: source)
      return try await write(source, image: true, window: window)
    case "testMovie":
      guard let folder = testFolder else { throw MovieError("Test mode only.") }
      return try Data(contentsOf: folder.appendingPathComponent("trade-card.mp4")).base64EncodedString()
    default: throw MovieError("Unknown export operation.")
    }
    return "ok"
  }
}

private final class MovieJob {
  private let folder: URL
  private let writer: AVAssetWriter
  private let input: AVAssetWriterInput
  private let adaptor: AVAssetWriterInputPixelBufferAdaptor
  private let size: CGSize
  private let seconds: Int
  private var frames = 0
  private let fps: Int32 = 24

  init(width: Int, height: Int, seconds: Int) throws {
    self.seconds = seconds
    self.size = CGSize(width: width, height: height)
    folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    writer = try AVAssetWriter(outputURL: folder.appendingPathComponent("silent.mp4"), fileType: .mp4)
    input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
      AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 6_000_000,
        AVVideoExpectedSourceFrameRateKey: fps, AVVideoMaxKeyFrameIntervalKey: 48]
    ])
    adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input,
      sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
        kCVPixelBufferCGImageCompatibilityKey as String: true,
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true
      ])
    guard writer.canAdd(input) else { throw MovieError("H.264 encoding unavailable.") }
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? MovieError("Could not start encoder.") }
    writer.startSession(atSourceTime: .zero)
  }

  deinit {
    if writer.status == .writing { writer.cancelWriting() }
    try? FileManager.default.removeItem(at: folder)
  }

  func append(_ data: Data) async throws {
    guard frames < seconds * Int(fps) else { throw MovieError("Too many frames.") }
    let deadline = Date().addingTimeInterval(10)
    while !input.isReadyForMoreMediaData {
      guard writer.status == .writing, Date() < deadline else {
        throw writer.error ?? MovieError("Encoder stalled.")
      }
      try await Task.sleep(nanoseconds: 4_000_000)
    }
    try autoreleasepool {
      guard let provider = CGDataProvider(data: data as CFData),
        let frame = CGImage(jpegDataProviderSource: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent),
        frame.width == Int(size.width), frame.height == Int(size.height),
        let pool = adaptor.pixelBufferPool
      else { throw MovieError("The frame could not be decoded.") }
      var buffer: CVPixelBuffer?
      guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer) == kCVReturnSuccess, let buffer
      else { throw MovieError("Video buffer allocation failed.") }
      CVPixelBufferLockBaseAddress(buffer, [])
      defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
      guard let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer),
        width: frame.width, height: frame.height, bitsPerComponent: 8,
        bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.noneSkipFirst.rawValue)
      else { throw MovieError("Video buffer cannot be drawn.") }
      context.draw(frame, in: CGRect(origin: .zero, size: size))
      guard adaptor.append(buffer, withPresentationTime: CMTime(value: Int64(frames), timescale: fps))
      else { throw writer.error ?? MovieError("Could not write frame.") }
      frames += 1
    }
  }

  func finish(audio: Data?) async throws -> URL {
    guard frames == seconds * Int(fps) else { throw MovieError("Incomplete recording.") }
    let length = CMTime(value: Int64(seconds), timescale: 1)
    input.markAsFinished()
    writer.endSession(atSourceTime: length)
    await writer.finishWriting()
    guard writer.status == .completed else { throw writer.error ?? MovieError("Video encoding failed.") }
    guard let audio else { return writer.outputURL }

    let music = folder.appendingPathComponent("soundtrack.wav")
    try audio.write(to: music)
    let videoAsset = AVURLAsset(url: writer.outputURL)
    let audioAsset = AVURLAsset(url: music)
    let mix = AVMutableComposition()
    guard let video = try await videoAsset.loadTracks(withMediaType: .video).first,
      let sound = try await audioAsset.loadTracks(withMediaType: .audio).first,
      let picture = mix.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
      let track = mix.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { throw MovieError("Could not read the music or video.") }
    let range = CMTimeRange(start: .zero, duration: length)
    try picture.insertTimeRange(range, of: video, at: .zero)
    try track.insertTimeRange(range, of: sound, at: .zero)
    guard let export = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetHighestQuality)
    else { throw MovieError("Music mixing unavailable.") }
    let result = folder.appendingPathComponent("card.mp4")
    export.outputURL = result
    export.outputFileType = .mp4
    export.shouldOptimizeForNetworkUse = true
    await export.export()
    guard export.status == .completed else { throw export.error ?? MovieError("Audio export failed.") }
    return result
  }
}
