// Renders build/icon.svg to build/icon.png (512x512) and build/icon.ico
// (16-256 px, PNG entries) using Electron's own renderer, so no extra image
// tooling is needed. Run: npm run icon
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const root = join(__dirname, '..');
  const svg = readFileSync(join(root, 'build', 'icon.svg'), 'utf8');
  const win = new BrowserWindow({
    width: 512, height: 512, show: false, frame: false, transparent: true,
    useContentSize: true, webPreferences: { offscreen: true },
  });
  win.webContents.setZoomFactor(1);
  const html = `<html><body style="margin:0;background:transparent">${svg}</body></html>`;
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  writeFileSync(join(root, 'build', 'icon.png'), img.resize({ width: 512, height: 512 }).toPNG());
  console.log('wrote build/icon.png', img.getSize());
  writeFileSync(join(root, 'build', 'icon.ico'), toIco(img));
  console.log('wrote build/icon.ico');
  app.quit();
});

// Windows uses .ico for taskbar, Start menu and shortcut icons. The 256 px
// entry is PNG (the usual form); smaller ones are classic 32-bit bitmaps,
// because some shell code paths read PNG only at 256 px and otherwise fall
// back to the executable's icon (the Electron logo in development).
function toIco(img) {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = sizes.map((s) => {
    const scaled = img.resize({ width: s, height: s, quality: 'best' });
    return s >= 256 ? scaled.toPNG() : toDib(scaled.toBitmap(), s);
  });
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(s >= 256 ? 0 : s, e);
    header.writeUInt8(s >= 256 ? 0 : s, e + 1);
    header.writeUInt16LE(1, e + 4); // colour planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(pngs[i].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  return Buffer.concat([header, ...pngs]);
}

// An ICO bitmap entry: BITMAPINFOHEADER (height doubled for the AND mask),
// bottom-up BGRA pixels with straight alpha, then an all-zero 1-bit AND mask.
// nativeImage.toBitmap() on Windows gives top-down, premultiplied BGRA.
function toDib(bgra, s) {
  const info = Buffer.alloc(40);
  info.writeUInt32LE(40, 0);
  info.writeInt32LE(s, 4);
  info.writeInt32LE(s * 2, 8);
  info.writeUInt16LE(1, 12); // planes
  info.writeUInt16LE(32, 14); // bits per pixel
  const pixels = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const src = (y * s + x) * 4;
      const dst = ((s - 1 - y) * s + x) * 4;
      const a = bgra[src + 3];
      for (let c = 0; c < 3; c++) pixels[dst + c] = a ? Math.min(255, Math.round((bgra[src + c] * 255) / a)) : 0;
      pixels[dst + 3] = a;
    }
  }
  const mask = Buffer.alloc(Math.ceil(s / 32) * 4 * s);
  return Buffer.concat([info, pixels, mask]);
}
