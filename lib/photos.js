// Lecture des photos : dates de prise de vue, aperçus des RAW, regroupement.
const fs = require('fs');
const path = require('path');

const JPEG = new Set(['.jpg', '.jpeg']);
const WEB = new Set(['.jpg', '.jpeg', '.png']);
const RAW = new Set(['.cr2', '.cr3', '.nef', '.nrw', '.arw', '.dng', '.orf', '.rw2', '.raf', '.pef', '.srw']);
const TRASH = 'À jeter';
const OLD = '_anciennes versions';

const ext = (f) => path.extname(f).toLowerCase();
const isPhoto = (f) => WEB.has(ext(f)) || RAW.has(ext(f));

async function walk(dir, out = []) {
  let entries;
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== TRASH && e.name !== OLD && !e.name.startsWith('.') && !e.name.endsWith('.lrdata')) await walk(full, out);
    } else if (e.isFile()) out.push(full);
  }
  return out;
}

// Bloc TIFF/EXIF commençant à `base` : date de prise de vue, orientation, appareil et objectif.
function readTiff(buf, base) {
  const res = {};
  const le = buf.toString('latin1', base, base + 2) === 'II';
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const ifd = (off, depth) => {
    const start = base + off;
    if (depth > 2 || start + 2 > buf.length) return;
    const n = u16(start);
    for (let i = 0; i < n; i++) {
      const e = start + 2 + i * 12;
      if (e + 12 > buf.length) return;
      const tag = u16(e);
      if (tag === 0x0112) res.orientation = u16(e + 8);
      if (tag === 0x0110 || tag === 0xa434) {
        const length = Math.min(u32(e + 4), 128);
        const at = length <= 4 ? e + 8 : base + u32(e + 8);
        const text = buf.toString('utf8', at, at + length).split('\0')[0].trim();
        if (text) res[tag === 0x0110 ? 'camera' : 'lens'] = text;
      }
      if (tag === 0x8769) ifd(u32(e + 8), depth + 1);
      if (tag === 0x9003 || tag === 0x0132) {
        const at = base + u32(e + 8);
        const s = buf.toString('latin1', at, at + 19);
        if (tag === 0x9003) res.original = s; else res.modified = s;
      }
    }
  };
  if (base + 8 <= buf.length) ifd(u32(base + 4), 0);
  return res;
}

function parseDate(s) {
  const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(s || '');
  if (!m || m[1] < '1990') return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

function readMetaFromBuffer(buf) {
  let tiff = {};
  const isTiff = (at) => ['II', 'MM'].includes(buf.toString('latin1', at, at + 2));
  if (isTiff(0)) tiff = readTiff(buf, 0);
  else {
    const i = buf.indexOf('Exif\0\0', 0, 'latin1');
    if (i >= 0) tiff = readTiff(buf, i + 6);
    else {
      // RAW Canon récents (.cr3) : les informations sont dans des blocs « CMT1 » et « CMT2 ».
      for (const box of ['CMT1', 'CMT2']) {
        const at = buf.indexOf(box, 0, 'latin1');
        if (at >= 0 && isTiff(at + 4)) Object.assign(tiff, readTiff(buf, at + 4));
      }
    }
  }
  let time = parseDate(tiff.original) || parseDate(tiff.modified);
  if (!time) {
    const m = /(?:19|20)\d\d:\d\d:\d\d \d\d:\d\d:\d\d/.exec(buf.toString('latin1'));
    if (m) time = parseDate(m[0]);
  }
  return { time, orientation: tiff.orientation || 1, camera: tiff.camera || '', lens: tiff.lens || '' };
}

const metaCache = new Map();

async function readMeta(file) {
  const { mtimeMs, size } = await fs.promises.stat(file);
  const key = `${file}|${mtimeMs}|${size}`;
  if (!metaCache.has(key)) metaCache.set(key, await loadMeta(file));
  return metaCache.get(key);
}

async function loadMeta(file) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.alloc(256 * 1024);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const meta = readMetaFromBuffer(buf.subarray(0, bytesRead));
    if (!meta.time) meta.time = (await handle.stat()).mtimeMs;
    return meta;
  } finally { await handle.close(); }
}

// Fin d'un JPEG débutant à `start`, ou -1 s'il est invalide ou « lossless » (données RAW).
function jpegEnd(buf, start) {
  let p = start + 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xff) return -1;
    const marker = buf[p + 1];
    if (marker === 0xff) { p++; continue; }
    if (marker === 0xc3) return -1;
    const len = buf.readUInt16BE(p + 2);
    if (marker === 0xda) {
      const end = buf.indexOf(Buffer.from([0xff, 0xd9]), p + 2 + len);
      return end < 0 ? -1 : end + 2;
    }
    p += 2 + len;
  }
  return -1;
}

// Plus grand JPEG intégré dans un fichier RAW.
function extractPreview(buf) {
  const soi = Buffer.from([0xff, 0xd8, 0xff]);
  let best = null;
  let at = buf.indexOf(soi);
  while (at >= 0) {
    const end = jpegEnd(buf, at);
    if (end > 0 && (!best || end - at > best.length)) best = buf.subarray(at, end);
    at = buf.indexOf(soi, end > 0 ? end : at + 1);
  }
  return best;
}

// Segment EXIF minimal, pour qu'un aperçu RAW s'affiche dans le bon sens.
function withOrientation(jpeg, orientation) {
  if (orientation <= 1 || jpeg.subarray(0, 4096).includes('Exif\0\0', 0, 'latin1')) return jpeg;
  const app1 = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000100000000000000', 'hex');
  app1.writeUInt16LE(orientation, 28);
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}

async function preview(file) {
  const buf = await fs.promises.readFile(file);
  if (WEB.has(ext(file))) return { type: ext(file) === '.png' ? 'image/png' : 'image/jpeg', data: buf };
  const jpeg = extractPreview(buf);
  if (!jpeg) return null;
  return { type: 'image/jpeg', data: withOrientation(jpeg, readMetaFromBuffer(buf.subarray(0, 256 * 1024)).orientation) };
}

// Une « vue » réunit les fichiers d'une même prise : RAW + JPEG + fichier .xmp.
async function listShots(folder) {
  const byKey = new Map();
  const files = await walk(folder);
  const key = (f) => path.join(path.dirname(f), path.basename(f, path.extname(f))).toLowerCase();
  for (const f of files.filter(isPhoto)) {
    const k = key(f);
    if (!byKey.has(k)) byKey.set(k, { files: [] });
    byKey.get(k).files.push(f);
  }
  for (const f of files.filter((x) => ext(x) === '.xmp')) byKey.get(key(f))?.files.push(f);
  const shots = [];
  for (const shot of byKey.values()) {
    const main = shot.files.find((f) => JPEG.has(ext(f))) || shot.files.find(isPhoto);
    const meta = await readMeta(main);
    shots.push({ main, files: shot.files, time: meta.time, raw: shot.files.some((f) => RAW.has(ext(f))) });
  }
  return shots.sort((a, b) => a.time - b.time || a.main.localeCompare(b.main));
}

// Nouveau groupe dès que deux photos sont séparées de plus de `gapSeconds`.
function groupShots(shots, gapSeconds) {
  const groups = [];
  let previous = null;
  for (const s of shots) {
    if (previous === null || s.time - previous > gapSeconds * 1000) groups.push([]);
    groups[groups.length - 1].push(s);
    previous = s.time;
  }
  return groups;
}

module.exports = { TRASH, OLD, RAW, isPhoto, walk, readMeta, readMetaFromBuffer, preview, extractPreview, listShots, groupShots };
