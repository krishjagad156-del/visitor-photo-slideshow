const sharp = require('sharp');
const convertHeic = require('heic-convert');

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);

/**
 * Identify the REAL file type from its first bytes ("magic numbers").
 * The file name and the browser-supplied MIME type are never trusted.
 * Returns 'jpeg' | 'png' | 'gif' | 'webp' | 'heic' | null.
 */
function detectType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('latin1', 4, 8) === 'ftyp' && HEIC_BRANDS.has(buf.toString('latin1', 8, 12))) return 'heic';
  return null;
}

/**
 * Decode, auto-rotate, downscale and re-encode as JPEG.
 * Re-encoding strips EXIF metadata (GPS location!) and neutralises polyglot/malicious payloads.
 */
async function processImage(buf, type) {
  let input = buf;
  if (type === 'heic') {
    const out = await convertHeic({ buffer: buf, format: 'JPEG', quality: 0.9 });
    input = Buffer.from(out);
  }
  const { data, info } = await sharp(input, { limitInputPixels: 50_000_000 })
    .rotate() // apply EXIF orientation before metadata is dropped
    .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height };
}

module.exports = { detectType, processImage };
