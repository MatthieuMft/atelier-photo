// La photothèque : index des photos, recherche et calendrier.
const fs = require('fs');
const path = require('path');
const photos = require('./photos');
const { isInside } = require('./actions');

const VERSION = 2;
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const normalize = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dayOf = (time) => {
  const d = new Date(time);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// Relit seulement les fichiers nouveaux ou modifiés. Un disque débranché garde ses entrées.
async function buildIndex(roots, exclude, known, progress = {}) {
  const next = {};
  const files = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) {
      for (const [file, entry] of Object.entries(known)) if (isInside(root, file)) next[file] = entry;
      continue;
    }
    for (const file of await photos.walk(root)) if (photos.isPhoto(file) && !exclude.some((x) => isInside(x, file) && !isInside(x, root))) files.push(file);
  }
  progress.total = files.length;
  progress.done = 0;
  for (const file of files) {
    try {
      const mtime = (await fs.promises.stat(file)).mtimeMs;
      const old = known[file];
      if (old?.v === VERSION && old.mtime === mtime) next[file] = old;
      else {
        const meta = await photos.readMeta(file);
        next[file] = { v: VERSION, mtime, time: meta.time, camera: meta.camera, lens: meta.lens };
      }
    } catch { /* fichier illisible : ignoré */ }
    progress.done++;
  }
  return next;
}

// Une vue par prise : le RAW et le JPEG d'une même photo ne comptent qu'une fois.
function toShots(index, roots) {
  const available = roots.filter((r) => fs.existsSync(r));
  const byKey = new Map();
  for (const [file, entry] of Object.entries(index)) {
    const root = available.find((r) => isInside(r, file));
    if (!root) continue;
    const key = file.slice(0, -path.extname(file).length).toLowerCase();
    const raw = photos.RAW.has(path.extname(file).toLowerCase());
    const shot = byKey.get(key);
    if (shot) {
      shot.raw ||= raw;
      shot.camera ||= entry.camera;
      shot.lens ||= entry.lens;
      if (!raw) shot.file = file;
    } else byKey.set(key, { file, root, raw, time: entry.time, camera: entry.camera, lens: entry.lens });
  }
  const shots = [...byKey.values()];
  for (const s of shots) {
    const d = new Date(s.time);
    s.day = dayOf(s.time);
    s.text = normalize([path.basename(s.root), path.relative(s.root, s.file), MONTHS[d.getMonth()], d.getFullYear(), s.camera || '', s.lens || ''].join(' '));
  }
  return shots.sort((a, b) => b.time - a.time);
}

const count = (values) => {
  const totals = new Map();
  for (const v of values) if (v) totals.set(v, (totals.get(v) || 0) + 1);
  return [...totals].map(([value, total]) => ({ value, total })).sort((a, b) => String(b.value).localeCompare(String(a.value), 'fr', { numeric: true }));
};

// Tous les mots tapés doivent se retrouver (nom de dossier ou de fichier, mois, année, objectif).
function search(shots, { q = '', year = '', date = '', lens = '', camera = '' }, limit = 120) {
  const words = normalize(q).split(/\s+/).filter(Boolean);
  const found = shots.filter((s) => (!year || s.day.startsWith(year)) && (!date || s.day === date)
    && (!lens || s.lens === lens) && (!camera || s.camera === camera) && words.every((w) => s.text.includes(w)));
  return { count: found.length, items: found.slice(0, limit).map(({ file, time, raw }) => ({ file, time, raw })) };
}

const facets = (shots) => ({
  years: count(shots.map((s) => s.day.slice(0, 4))),
  lenses: count(shots.map((s) => s.lens)),
  cameras: count(shots.map((s) => s.camera)),
});

function calendar(shots, year) {
  const years = count(shots.map((s) => s.day.slice(0, 4)));
  const chosen = years.some((y) => y.value === year) ? year : years[0]?.value || '';
  const days = {};
  for (const s of shots) if (s.day.startsWith(chosen) && chosen) days[s.day] = (days[s.day] || 0) + 1;
  return { years, year: chosen, days };
}

module.exports = { buildIndex, toShots, search, facets, calendar, dayOf };
