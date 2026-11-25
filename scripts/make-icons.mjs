// Builds the site icons in public/ from the brand artwork in src/lib/brand.js:
//   favicon.svg, favicon.ico (16/32/48), favicon-192.png, favicon-512.png,
//   favicon-maskable-512.png (Android, full-bleed with a safe margin),
//   apple-touch-icon.png (180, square: iOS rounds the corners itself).
//
// Run after changing the logo:  node scripts/make-icons.mjs
// (uses sharp from devDependencies; nothing is downloaded)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { MARK, PALETTE, LOGO_STOPS, LOGO_COLORS } from "../src/lib/brand.js";

const out = (name) => fileURLToPath(new URL(`../public/${name}`, import.meta.url));

// The bold moon + star in deep navy on the logo gradient (mostly lavender,
// a small periwinkle touch in the middle, light pink).
// radius: corner rounding of the tile (0 = square); scale: mark size (1 = full).
function iconSvg({ radius = 15, scale = 1 } = {}) {
  const { moon, cut, star, spark } = MARK;
  const shift = (64 * (1 - scale)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<defs>
<linearGradient id="sig" x1="0" y1="0" x2="1" y2="1">${LOGO_STOPS.map((o, i) => `<stop offset="${o}" stop-color="${LOGO_COLORS.tile[i]}"/>`).join("")}</linearGradient>
<mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><rect width="64" height="64" fill="#fff"/><circle cx="${cut.cx}" cy="${cut.cy}" r="${cut.r}" fill="#000"/></mask>
</defs>
<rect width="64" height="64" rx="${radius}" fill="url(#sig)"/>
<g transform="translate(${shift} ${shift}) scale(${scale})" fill="${PALETTE.navy}">
<circle cx="${moon.cx}" cy="${moon.cy}" r="${moon.r}" mask="url(#cut)"/>
<path d="${star}"/>
<circle cx="${spark.cx}" cy="${spark.cy}" r="${spark.r}"/>
</g>
</svg>
`;
}

const png = (svg, size) => sharp(Buffer.from(svg), { density: 72 * (size / 64) * 2 }).resize(size, size).png().toBuffer();

// A .ico file holding PNG images (supported by every current browser).
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e); header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2); header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.data)]);
}

const rounded = iconSvg();
writeFileSync(out("favicon.svg"), rounded);
writeFileSync(out("favicon-192.png"), await png(rounded, 192));
writeFileSync(out("favicon-512.png"), await png(rounded, 512));
writeFileSync(out("favicon-maskable-512.png"), await png(iconSvg({ radius: 0, scale: 0.72 }), 512));
writeFileSync(out("apple-touch-icon.png"), await png(iconSvg({ radius: 0, scale: 0.84 }), 180));
writeFileSync(out("favicon.ico"), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(rounded, size) })))));
console.log("Icons written to public/");
