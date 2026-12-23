import Cocoa
// 화면의 돛단배(ui/index.html 의 #dm-mark)로 앱 아이콘과 메뉴 막대 그림을 만든다.  swift icon.swift <받을 폴더>
let out = CommandLine.arguments[1], mark = [("M30 10 L30 40 L11 40 Z", "#FFB380"), ("M34 4 L34 40 L56 40 Z", "#FF6C02"), ("M4 44 H60 C56 55 46 60 32 60 C18 60 8 55 4 44 Z", "#222222")]
func save(_ svg: String, _ px: Int, _ name: String) {
  let img = NSImage(data: svg.data(using: .utf8)!)!
  let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r)
  img.draw(in: NSRect(x: 0, y: 0, width: px, height: px))
  try! r.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out + "/" + name))
}
let paths = mark.map { "<path d='\($0.0)' fill='\($0.1)'/>" }.joined()
let app = "<svg xmlns='http://www.w3.org/2000/svg' width='1024' height='1024' viewBox='0 0 1024 1024'><rect x='100' y='100' width='824' height='824' rx='185' fill='#fff'/><rect x='101' y='101' width='822' height='822' rx='184' fill='none' stroke='#000' stroke-opacity='.08' stroke-width='2'/><g transform='translate(256 252) scale(8)'>\(paths)</g></svg>"
for (px, n) in [(16, "16x16"), (32, "16x16@2x"), (32, "32x32"), (64, "32x32@2x"), (128, "128x128"), (256, "128x128@2x"), (256, "256x256"), (512, "256x256@2x"), (512, "512x512"), (1024, "512x512@2x")] { save(app, px, "icon_\(n).png") }
save("<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='-4 -4 72 72'>\(mark.map { "<path d='\($0.0)'/>" }.joined())</svg>", 36, "menubar.png")
