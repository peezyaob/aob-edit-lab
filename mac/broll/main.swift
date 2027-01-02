// AOB B-roll: looks through this Mac's Photos library once a day for videos he filmed himself (owner, 2027-01-02: "Only videos I filmed"),
// sends a few small stills of each new one to the Lab to be sorted, and then the clip itself, without its sound.
// It only reads Photos. It never changes or deletes anything there, and a clip the Lab holds for his yes is not sent.
//   broll --look      says what it would do and sends nothing
//   broll --ask       asks for Photos access and stops
//   broll [--most N]  the daily check
import AppKit
import AVFoundation
import Foundation
import Photos
import SQLite3

let home = FileManager.default.homeDirectoryForCurrentUser
let folder = home.appendingPathComponent("Library/Application Support/AOB B-roll"), temp = FileManager.default.temporaryDirectory.appendingPathComponent("aob-broll")
let place = URL(string: "https://fdcaugbezpkwortcfeph.supabase.co/functions/v1/lab-broll")!
let longest = 30.0, heavy = 150_000_000.0
let args = CommandLine.arguments, look = args.contains("--look")
struct Stop: Error { let says: String }
func say(_ t: String) { print("\(ISO8601DateFormatter().string(from: Date())) \(t)"); fflush(stdout) }

/// A video he filmed: the phone's Camera app or his DJI camera. Screen recordings, saved posts, sent clips, hidden and deleted videos are left out.
struct Film { let uuid: String; let seconds: Double; let bytes: Double; let at: Date; let name: String }
func filmed() throws -> [Film] {
  let from = home.appendingPathComponent("Pictures/Photos Library.photoslibrary/database"), fm = FileManager.default
  for end in ["", "-wal", "-shm"] { // a copy, so Photos is never kept waiting
    let to = temp.appendingPathComponent("Photos.sqlite" + end); try? fm.removeItem(at: to)
    do { try fm.copyItem(at: from.appendingPathComponent("Photos.sqlite" + end), to: to) } catch { if end.isEmpty { throw Stop(says: "macOS didn't allow reading the Photos library.") } }
  }
  var db: OpaquePointer?, q: OpaquePointer?; defer { sqlite3_finalize(q); sqlite3_close(db); for end in ["", "-wal", "-shm"] { try? fm.removeItem(at: temp.appendingPathComponent("Photos.sqlite" + end)) } }
  let sql = """
    select a.ZUUID, a.ZDURATION, coalesce(x.ZORIGINALFILESIZE, 0), a.ZDATECREATED, coalesce(x.ZORIGINALFILENAME, '') from ZASSET a join ZADDITIONALASSETATTRIBUTES x on x.ZASSET = a.Z_PK
    where a.ZKIND = 1 and a.ZTRASHEDSTATE = 0 and a.ZHIDDEN = 0 and a.ZKINDSUBTYPE <> 103 and a.ZDURATION >= 1 and x.ZIMPORTEDBYBUNDLEIDENTIFIER in (select distinct ZIMPORTEDBYBUNDLEIDENTIFIER from ZADDITIONALASSETATTRIBUTES where ZIMPORTEDBYDISPLAYNAME in ('Camera', 'DJI Mimo'))
    order by a.ZDATECREATED desc
    """
  guard sqlite3_open(temp.appendingPathComponent("Photos.sqlite").path, &db) == SQLITE_OK, sqlite3_prepare_v2(db, sql, -1, &q, nil) == SQLITE_OK else { throw Stop(says: "This version of Photos keeps its list differently.") }
  var out: [Film] = []
  while sqlite3_step(q) == SQLITE_ROW { out.append(Film(uuid: String(cString: sqlite3_column_text(q, 0)), seconds: sqlite3_column_double(q, 1), bytes: sqlite3_column_double(q, 2), at: Date(timeIntervalSinceReferenceDate: sqlite3_column_double(q, 3)), name: String(cString: sqlite3_column_text(q, 4)))) }
  return out
}

func wait<T>(_ seconds: Double, _ start: (@escaping (T?) -> Void) -> Void) -> T? {
  let done = DispatchSemaphore(value: 0); var got: T?; start { got = $0; done.signal() }
  return done.wait(timeout: .now() + seconds) == .success ? got : nil
}
let key = (try? String(contentsOf: folder.appendingPathComponent("key"), encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
func ask(_ body: [String: Any]) throws -> [String: Any] {
  var r = URLRequest(url: place, timeoutInterval: 120); r.httpMethod = "POST"; r.setValue(key, forHTTPHeaderField: "x-lab-mac"); r.setValue("application/json", forHTTPHeaderField: "content-type"); r.httpBody = try JSONSerialization.data(withJSONObject: body)
  guard let data: Data = wait(130, { back in URLSession.shared.dataTask(with: r) { d, _, _ in back(d) }.resume() }), let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw Stop(says: "The Lab couldn't be reached.") }
  if j["ok"] as? Bool != true { throw Stop(says: j["error"] as? String ?? "The Lab couldn't be reached.") }
  return j
}
func send(_ file: URL, to url: URL, type: String) throws {
  var r = URLRequest(url: url, timeoutInterval: 1800); r.httpMethod = "PUT"; r.setValue(type, forHTTPHeaderField: "content-type")
  let code: Int? = wait(1800) { back in URLSession.shared.uploadTask(with: r, fromFile: file) { _, a, _ in back((a as? HTTPURLResponse)?.statusCode) }.resume() }
  if code != 200 { throw Stop(says: "The upload stopped.") }
}

func jpeg(_ i: CGImage) -> Data? { NSBitmapImageRep(cgImage: i).representation(using: .jpeg, properties: [.compressionFactor: 0.7]) }
/// The video from Photos. It comes down from iCloud when it isn't on this Mac.
func video(_ a: PHAsset, _ mode: PHVideoRequestOptionsDeliveryMode) -> AVAsset? {
  let o = PHVideoRequestOptions(); o.isNetworkAccessAllowed = true; o.deliveryMode = mode; o.version = .original
  return wait(mode == .highQualityFormat ? 900 : 180) { back in PHImageManager.default().requestAVAsset(forVideo: a, options: o) { v, _, _ in back(v) } }
}
/// Three small pictures from along the clip. If it can't be opened, the one Photos already keeps.
func stills(_ a: PHAsset, _ seconds: Double) -> [[String: Any]] {
  var out: [[String: Any]] = []
  if let v = video(a, .mediumQualityFormat) {
    let g = AVAssetImageGenerator(asset: v); g.appliesPreferredTrackTransform = true; g.maximumSize = CGSize(width: 768, height: 768)
    for part in [0.2, 0.5, 0.8] { if let i = try? g.copyCGImage(at: CMTime(seconds: seconds * part, preferredTimescale: 600), actualTime: nil), let d = jpeg(i) { out.append(["at": seconds * part, "image": d.base64EncodedString()]) } }
  }
  if out.isEmpty {
    let o = PHImageRequestOptions(); o.isSynchronous = true; o.isNetworkAccessAllowed = true; o.deliveryMode = .highQualityFormat; o.resizeMode = .exact
    PHImageManager.default().requestImage(for: a, targetSize: CGSize(width: 768, height: 768), contentMode: .aspectFit, options: o) { i, _ in
      if let c = i?.cgImage(forProposedRect: nil, context: nil, hints: nil), let d = jpeg(c) { out.append(["at": 0, "image": d.base64EncodedString()]) }
    }
  }
  return out
}
/// The best stretch as a file of its own, picture only. A huge one is made 1080p; any other keeps the exact picture the camera made.
func cut(_ a: PHAsset, _ f: Film, from best: Double) throws -> (URL, Double) {
  guard let v = video(a, .highQualityFormat), let track = v.tracks(withMediaType: .video).first else { throw Stop(says: "iCloud didn't send the clip.") }
  let whole = track.timeRange.duration.seconds, long = min(longest, whole), start = max(0, min(best, whole - long)), range = CMTimeRange(start: CMTime(seconds: start, preferredTimescale: 600), duration: CMTime(seconds: long, preferredTimescale: 600))
  let reel = AVMutableComposition(); guard let line = reel.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) else { throw Stop(says: "The clip couldn't be read.") }
  try line.insertTimeRange(range, of: track, at: .zero); line.preferredTransform = track.preferredTransform
  let big = f.bytes * long / max(1, f.seconds) > heavy, file = temp.appendingPathComponent(f.uuid + ".mov"); try? FileManager.default.removeItem(at: file)
  guard let s = AVAssetExportSession(asset: reel, presetName: big ? AVAssetExportPresetHEVC1920x1080 : AVAssetExportPresetPassthrough) else { throw Stop(says: "The clip couldn't be read.") }
  s.outputURL = file; s.outputFileType = .mov; s.metadata = v.metadata.filter { $0.identifier == .quickTimeMetadataCreationDate || $0.commonKey == .commonKeyCreationDate } // only the day it was filmed goes along: never the place, and nothing about his phone
  let ok: Bool? = wait(1200) { back in s.exportAsynchronously { back(s.status == .completed) } }
  if ok != true { throw Stop(says: "The clip couldn't be made ready.") }
  return (file, long)
}

func run() throws {
  try FileManager.default.createDirectory(at: temp, withIntermediateDirectories: true); try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  let may: PHAuthorizationStatus? = wait(600) { back in PHPhotoLibrary.requestAuthorization(for: .readWrite) { back($0) } }
  if args.contains("--ask") { say("Photos access: \(may == .authorized ? "yes" : "no")"); return }
  guard may == .authorized else { throw Stop(says: "It needs your OK to see Photos.") }
  let all = try filmed()
  if look { say("\(all.count) videos he filmed, \(Int(all.reduce(0) { $0 + $1.seconds } / 60)) minutes. Nothing was sent."); return }
  guard !key.isEmpty else { throw Stop(says: "This Mac isn't connected to the Lab.") }
  let known = try ask(["action": "known"])["known"] as? [String: String] ?? [:], id = { (f: Film) in "mac-" + f.uuid.lowercased() }
  let todo = all.filter { let k = known[id($0)]; return k == nil || k == "file" }, most = args.firstIndex(of: "--most").flatMap { args.indices.contains($0 + 1) ? Int(args[$0 + 1]) : nil } ?? 250
  var added = 0, tried = 0, missed = 0, wrong = ""
  for f in todo.prefix(most) {
    tried += 1
    do {
      try autoreleasepool {
        guard let a = PHAsset.fetchAssets(withLocalIdentifiers: [f.uuid + "/L0/001"], options: nil).firstObject else { throw Stop(says: "Photos didn't find a clip.") }
        let r = try ask(["action": "sort", "id": id(f), "ext": "mov", "seconds": f.seconds, "filmedAt": ISO8601DateFormatter().string(from: f.at), "stills": stills(a, f.seconds)])
        if let up = r["upload"] as? [String: Any], let path = up["path"] as? String, let to = (up["signedUrl"] as? String).flatMap(URL.init(string:)) {
          let (file, long) = try cut(a, f, from: (r["clip"] as? [String: Any])?["best"] as? Double ?? 0); defer { try? FileManager.default.removeItem(at: file) }
          try send(file, to: to, type: "video/quicktime"); _ = try ask(["action": "done", "id": id(f), "path": path, "seconds": long])
        }
        added += 1; missed = 0
      }
    } catch { // one bad clip never stops the rest, but five in a row means something else is wrong
      wrong = (error as? Stop)?.says ?? "A clip couldn't be read."; missed += 1; say("\(f.uuid): \(wrong)"); if missed == 5 || wrong.contains("one day") || wrong.contains("connected") { break }
    }
  }
  say("\(added) of \(todo.count) new clips done")
  _ = try ask(["action": "checked", "found": all.count, "added": added, "left": max(0, todo.count - added), "wrong": missed == 5 ? wrong : ""])
}

let awake = ProcessInfo.processInfo.beginActivity(options: [.idleSystemSleepDisabled, .suddenTerminationDisabled], reason: "Sorting B-roll")
DispatchQueue.global().async {
  var code: Int32 = 0
  do { try run() } catch { let w = (error as? Stop)?.says ?? error.localizedDescription; say(w); code = 1; if !look && !key.isEmpty { _ = try? ask(["action": "checked", "wrong": w]) } }
  exit(code)
}
let app = NSApplication.shared; app.setActivationPolicy(.accessory); app.run()
