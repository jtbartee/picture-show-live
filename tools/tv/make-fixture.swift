// Writes tests/fixtures/broadcast-3h.mp4: three hours of a slowly changing
// colour field at 1 frame per second, 160x90, H.264 with a keyframe every 10 s
// and the index at the front -- a stand-in for an Archive print that a local
// server can serve with byte ranges, so the TV tests can seek anywhere in a
// feature-length "film" without touching the network.
//   swift tools/tv/make-fixture.swift tests/fixtures/broadcast-3h.mp4
import AVFoundation
import CoreVideo

let out = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "broadcast-3h.mp4")
try? FileManager.default.removeItem(at: out)
let w = 160, h = 90, seconds = 3 * 3600
let writer = try! AVAssetWriter(outputURL: out, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 12000, AVVideoMaxKeyFrameIntervalKey: 10,
                                    AVVideoProfileLevelKey: AVVideoProfileLevelH264BaselineAutoLevel]])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h])
writer.add(input)
writer.startWriting()
writer.startSession(atSourceTime: .zero)
for s in 0...seconds {
  while !input.isReadyForMoreMediaData { usleep(1000) }
  var pb: CVPixelBuffer?
  CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
  CVPixelBufferLockBaseAddress(pb!, [])
  let base = CVPixelBufferGetBaseAddress(pb!)!.assumingMemoryBound(to: UInt8.self)
  let row = CVPixelBufferGetBytesPerRow(pb!)
  let m = s / 60
  for y in 0..<h { for x in 0..<w {
    let p = base + y * row + x * 4
    // minutes as a bar across the top, a slow hue drift below
    let bar = y < 10 && x < (m % 160)
    p[0] = bar ? 255 : UInt8((s / 7) % 200 + 30); p[1] = bar ? 255 : UInt8((m * 3) % 200 + 30); p[2] = bar ? 255 : 60; p[3] = 255
  } }
  CVPixelBufferUnlockBaseAddress(pb!, [])
  adaptor.append(pb!, withPresentationTime: CMTime(value: CMTimeValue(s), timescale: 1))
}
input.markAsFinished()
let sem = DispatchSemaphore(value: 0)
writer.finishWriting { sem.signal() }
sem.wait()
print(writer.status == .completed ? "wrote \(out.path)" : "failed: \(String(describing: writer.error))")
