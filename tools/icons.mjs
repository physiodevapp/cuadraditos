// Dibuja los iconos PNG de public/ (cuadrícula 3x3 de verdes) sin dependencias.
// Uso: node tools/icons.mjs  (solo hace falta si cambia el diseño del icono; los PNG van en el repo)
import { writeFileSync } from 'node:fs';
const G = [[29, 35, 43], [14, 68, 41], [0, 109, 50], [38, 166, 65], [57, 211, 83]];
const PAT = [[1, 3, 4], [2, 0, 3], [4, 2, 1]];
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const inRR = (px, py, x0, y0, x1, y1, r) => {
  if (px < x0 || px > x1 || py < y0 || py > y1) return false;
  const dx = Math.max(x0 + r - px, 0, px - (x1 - r)), dy = Math.max(y0 + r - py, 0, py - (y1 - r));
  return dx * dx + dy * dy <= r * r;
};
async function png(w, h, px) {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (type, data) => {
    const t = new TextEncoder().encode(type), out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
    dv.setUint32(0, data.length); out.set(t, 4); out.set(data, 8);
    dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}
// area: parte del lado que ocupa la cuadrícula; bgR: radio del fondo (null = sin fondo); mono: silueta blanca
async function icon(S, area, bgR, mono) {
  const shapes = [];
  if (bgR !== null) shapes.push([0, 0, S, S, bgR, [13, 17, 23]]);
  const a = area * S, off = (S - a) / 2, gap = a * 0.08, c = (a - 2 * gap) / 3;
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) {
    if (mono && PAT[r][k] === 0) continue;
    const x = off + k * (c + gap), y = off + r * (c + gap);
    shapes.push([x, y, x + c, y + c, c * 0.18, mono ? [255, 255, 255] : G[PAT[r][k]]]);
  }
  const px = new Uint8Array(S * S * 4), N = 4;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let R = 0, Gc = 0, B = 0, A = 0;
    for (let sy = 0; sy < N; sy++) for (let sx = 0; sx < N; sx++) {
      const qx = x + (sx + 0.5) / N, qy = y + (sy + 0.5) / N;
      let col = null;
      for (const s of shapes) if (inRR(qx, qy, s[0], s[1], s[2], s[3], s[4])) col = s[5];
      if (col) { R += col[0]; Gc += col[1]; B += col[2]; A++; }
    }
    const i = (y * S + x) * 4;
    if (A) { px[i] = R / A; px[i + 1] = Gc / A; px[i + 2] = B / A; px[i + 3] = (255 * A) / (N * N); }
  }
  return png(S, S, px);
}
const out = new URL('../public/', import.meta.url);
const icons = {
  'icon-192.png': [192, 0.70, 42],
  'icon-512.png': [512, 0.70, 112],
  'icon-maskable-512.png': [512, 0.56, 0],
  'icon-badge.png': [96, 0.84, null, true], // silueta blanca para la barra de estado de Android
};
for (const [name, args] of Object.entries(icons)) {
  writeFileSync(new URL(name, out), await icon(...args));
  console.log('public/' + name);
}
