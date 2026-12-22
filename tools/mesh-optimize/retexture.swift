// Repacks the textures of a one-mesh GLB and leaves mesh, skeleton and weights byte for byte as they were.
//   swiftc -O tools/mesh-optimize/retexture.swift -o <temp>/retexture          (macOS only, nothing to install)
//   <temp>/retexture in.glb out.glb <colour px> <normal px> <roughness px>
// The unused area between UV islands is filled from the nearest used pixel. Tripo leaves it black and mirror-smooth,
// and smaller mip levels mix that into every seam, which shows as white streaks on dark cloth.
// The source is only read, and an existing output file is never overwritten.
import AppKit
let a = CommandLine.arguments; guard a.count == 6 else { fatalError("retexture in.glb out.glb colour normal roughness") }
guard !FileManager.default.fileExists(atPath: a[2]) else { fatalError("output exists") }
let file = try! Data(contentsOf: URL(fileURLWithPath: a[1]))
func u32(_ d: Data, _ o: Int) -> Int { Int(d[o]) | Int(d[o + 1]) << 8 | Int(d[o + 2]) << 16 | Int(d[o + 3]) << 24 }
let n = u32(file, 12); var json = try! JSONSerialization.jsonObject(with: file.subdata(in: 20..<20 + n)) as! [String: Any]; let bin = file.subdata(in: (28 + n)..<file.count)
var views = json["bufferViews"] as! [[String: Any]], images = json["images"] as! [[String: Any]]; let accessors = json["accessors"] as! [[String: Any]]
func view(_ i: Int) -> Data { let v = views[i], o = v["byteOffset"] as? Int ?? 0; return bin.subdata(in: o..<o + (v["byteLength"] as! Int)) }
func array<T>(_ i: Int, _: T.Type) -> [T] { let d = view(accessors[i]["bufferView"] as! Int), o = accessors[i]["byteOffset"] as? Int ?? 0; return d.subdata(in: o..<d.count).withUnsafeBytes { Array($0.bindMemory(to: T.self)) } }
let part = ((json["meshes"] as! [[String: Any]])[0]["primitives"] as! [[String: Any]])[0], attributes = part["attributes"] as! [String: Int], indexAccessor = part["indices"] as! Int
let uv = array(attributes["TEXCOORD_0"]!, Float.self), index: [Int] = (accessors[indexAccessor]["componentType"] as! Int) == 5125 ? array(indexAccessor, UInt32.self).map(Int.init) : array(indexAccessor, UInt16.self).map(Int.init)
precondition(views[accessors[attributes["TEXCOORD_0"]!]["bufferView"] as! Int]["byteStride"] == nil || views[accessors[attributes["TEXCOORD_0"]!]["bufferView"] as! Int]["byteStride"] as! Int == 8)

/// For every pixel, the nearest pixel that a triangle really uses.
func nearest(_ s: Int) -> [Int32] {
  var from = [Int32](repeating: -1, count: s * s), queue = [Int32](); queue.reserveCapacity(s * s)
  for t in stride(from: 0, to: (accessors[indexAccessor]["count"] as! Int), by: 3) {
    let p = (0..<3).map { k in (Double(uv[index[t + k] * 2]) * Double(s) - 0.5, Double(uv[index[t + k] * 2 + 1]) * Double(s) - 0.5) }
    let area = (p[1].0 - p[0].0) * (p[2].1 - p[0].1) - (p[1].1 - p[0].1) * (p[2].0 - p[0].0); if abs(area) < 1e-9 { continue }
    let x0 = max(0, Int(p.map { $0.0 }.min()!.rounded(.down))), x1 = min(s - 1, Int(p.map { $0.0 }.max()!.rounded(.up))), y0 = max(0, Int(p.map { $0.1 }.min()!.rounded(.down))), y1 = min(s - 1, Int(p.map { $0.1 }.max()!.rounded(.up)))
    if x0 > x1 || y0 > y1 { continue }
    for y in y0...y1 { for x in x0...x1 { let X = Double(x), Y = Double(y)
      let w0 = ((p[1].0 - X) * (p[2].1 - Y) - (p[1].1 - Y) * (p[2].0 - X)) / area, w1 = ((p[2].0 - X) * (p[0].1 - Y) - (p[2].1 - Y) * (p[0].0 - X)) / area
      if w0 >= 0, w1 >= 0, w0 + w1 <= 1, from[y * s + x] < 0 { from[y * s + x] = Int32(y * s + x); queue.append(Int32(y * s + x)) } } }
  }
  print("used pixels", queue.count * 100 / (s * s), "%"); var head = 0
  while head < queue.count { let q = Int(queue[head]), x = q % s, y = q / s; head += 1
    for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] { let X = x + dx, Y = y + dy; if X < 0 || Y < 0 || X >= s || Y >= s { continue }; let r = Y * s + X; if from[r] < 0 { from[r] = from[q]; queue.append(Int32(r)) } } }
  return from
}
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
func canvas(_ s: Int, _ image: CGImage) -> CGContext { let c = CGContext(data: nil, width: s, height: s, bitsPerComponent: 8, bytesPerRow: s * 4, space: srgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!; c.interpolationQuality = .high; c.draw(image.copy(colorSpace: srgb)!, in: CGRect(x: 0, y: 0, width: s, height: s)); return c }
let material = (json["materials"] as! [[String: Any]])[0], pbr = material["pbrMetallicRoughness"] as! [String: Any], textures = json["textures"] as! [[String: Any]]
func source(_ t: Any?) -> Int { textures[(t as! [String: Any])["index"] as! Int]["source"] as! Int }
let wanted = [source(pbr["baseColorTexture"]): Int(a[3])!, source(material["normalTexture"]): Int(a[4])!, source(pbr["metallicRoughnessTexture"]): Int(a[5])!]
var fill: [Int: [Int32]] = [:], replaced: [Int: Data] = [:]
for (i, size) in wanted {
  let src = CGImageSourceCreateWithData(view(images[i]["bufferView"] as! Int) as CFData, nil)!, image = CGImageSourceCreateImageAtIndex(src, 0, nil)!, s = image.width; precondition(image.height == s)
  if fill[s] == nil { fill[s] = nearest(s) }; let from = fill[s]!, c = canvas(s, image), px = c.data!.bindMemory(to: UInt32.self, capacity: s * s)
  for k in 0..<s * s where Int(from[k]) != k && from[k] >= 0 { px[k] = px[Int(from[k])] }
  let out = NSMutableData(), d = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil)!; CGImageDestinationAddImage(d, canvas(size, c.makeImage()!).makeImage()!, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary); CGImageDestinationFinalize(d)
  replaced[images[i]["bufferView"] as! Int] = out as Data; images[i]["mimeType"] = "image/jpeg"; print("image", i, s, "->", size, out.length, "bytes")
}
var packed = Data(); for i in views.indices { while packed.count % 4 != 0 { packed.append(0) }; let d = replaced[i] ?? view(i); views[i]["byteOffset"] = packed.count; views[i]["byteLength"] = d.count; packed.append(d) }
while packed.count % 4 != 0 { packed.append(0) }
json["bufferViews"] = views; json["images"] = images; json["buffers"] = [["byteLength": packed.count]]
var text = try! JSONSerialization.data(withJSONObject: json, options: [.sortedKeys, .withoutEscapingSlashes]); while text.count % 4 != 0 { text.append(32) }
func le(_ v: Int) -> Data { Data([UInt8(v & 255), UInt8(v >> 8 & 255), UInt8(v >> 16 & 255), UInt8(v >> 24 & 255)]) }
var out = Data("glTF".utf8) + le(2) + le(12 + 8 + text.count + 8 + packed.count) + le(text.count) + Data("JSON".utf8) + text + le(packed.count) + Data([0x42, 0x49, 0x4e, 0]) + packed
try! out.write(to: URL(fileURLWithPath: a[2])); print(a[2], out.count, "bytes")
