// Reads the format and pixel size of an uploaded image from its header bytes,
// without decoding it (Workers has no image library, and none is needed: the
// browser already resized and re-encoded the photo before uploading).
//
// Only the two formats our browser-side encoder produces are accepted:
// WebP (lossy VP8, lossless VP8L or extended VP8X) and baseline/progressive
// JPEG. Anything else — or a file whose header doesn't parse — returns null.

const u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u24le = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u16be = (b, i) => (b[i] << 8) | b[i + 1];

function webpInfo(b) {
  if (b.length < 30) return null;
  const ascii = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WEBP") return null;
  const chunk = ascii(12, 4);
  if (chunk === "VP8X") {
    return { type: "image/webp", width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
  }
  if (chunk === "VP8 ") {
    // 3-byte frame tag, then the start code 9d 01 2a, then 14-bit sizes.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { type: "image/webp", width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    if (b[20] !== 0x2f) return null;
    const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
    return { type: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  return null;
}

// Start-of-frame markers that carry the image size (not DHT C4, JPG C8, DAC CC).
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegInfo(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) return null;
    let marker = b[i + 1];
    while (marker === 0xff && i + 2 < b.length) { i++; marker = b[i + 1]; } // fill bytes
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null; // end of image / scan before any frame header
    const len = u16be(b, i + 2);
    if (len < 2) return null;
    if (SOF.has(marker)) {
      if (i + 8 >= b.length) return null;
      return { type: "image/jpeg", width: u16be(b, i + 7), height: u16be(b, i + 5) };
    }
    i += 2 + len;
  }
  return null;
}

// Returns { type: "image/webp" | "image/jpeg", width, height } or null.
export function imageInfo(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const info = webpInfo(b) || jpegInfo(b);
  if (!info || !(info.width > 0) || !(info.height > 0)) return null;
  return info;
}
