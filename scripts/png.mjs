/** Minimal PNG writers (grayscale 8/16-bit, RGB) for the build scripts; Node only. */
import { deflateSync } from 'node:zlib';

/** CRC-32 of a PNG chunk. */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** A grayscale PNG (8 or 16 bits per pixel, 16-bit values big-endian as PNG wants). */
export function grayPng(size, pixels, bits) {
  const bytesPerPixel = bits / 8;
  const rowBytes = 1 + size * bytesPerPixel;
  const raw = Buffer.alloc(rowBytes * size);
  for (let row = 0; row < size; row++) {
    const o = row * rowBytes; // filter byte 0 (none)
    for (let col = 0; col < size; col++) {
      const v = pixels[row * size + col];
      if (bits === 16) raw.writeUInt16BE(v, o + 1 + col * 2);
      else raw[o + 1 + col] = v;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = bits;
  header[9] = 0; // grayscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** An RGB PNG from RGBA pixels (alpha dropped), `size` × `size`. */
export function rgbPng(size, rgba) {
  const rowBytes = 1 + size * 3;
  const raw = Buffer.alloc(rowBytes * size);
  for (let row = 0; row < size; row++) {
    const o = row * rowBytes;
    // Filter 1 (Sub: each byte minus the one a pixel to its left) shrinks smooth images a lot.
    raw[o] = 1;
    for (let col = 0; col < size; col++) {
      for (let k = 0; k < 3; k++) {
        const v = rgba[(row * size + col) * 4 + k];
        const left = col > 0 ? rgba[(row * size + col - 1) * 4 + k] : 0;
        raw[o + 1 + col * 3 + k] = (v - left) & 0xff;
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2; // truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
