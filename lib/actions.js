// Actions sur les fichiers. Règle du logiciel : on copie et on déplace, on ne supprime jamais.
const fs = require('fs');
const path = require('path');
const photos = require('./photos');

const fsp = fs.promises;

function isInside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

const statOrNull = (f) => fsp.stat(f).catch(() => null);

async function freeName(file) {
  const { dir, name, ext } = path.parse(file);
  let candidate = file;
  for (let i = 2; await statOrNull(candidate); i++) candidate = path.join(dir, `${name} (${i})${ext}`);
  return candidate;
}

// Copie via un fichier provisoire : une coupure ne laisse jamais de photo à moitié écrite sous son vrai nom.
async function safeCopy(from, to) {
  await fsp.mkdir(path.dirname(to), { recursive: true });
  const temp = to + '.copie-en-cours';
  await fsp.copyFile(from, temp);
  const s = await fsp.stat(from);
  await fsp.utimes(temp, s.atime, s.mtime);
  await fsp.rename(temp, to);
}

async function checkSpace(dir, bytes) {
  let probe = path.resolve(dir);
  while (!(await statOrNull(probe)) && path.dirname(probe) !== probe) probe = path.dirname(probe);
  const s = await fsp.statfs(probe);
  if (s.bavail * s.bsize < bytes) throw new Error('Pas assez de place sur le disque de destination.');
}

async function runCopies(copies, job) {
  job.total = copies.length;
  for (const c of copies) {
    job.label = path.basename(c.from);
    if (c.keepOld) {
      const old = await freeName(c.keepOld);
      await fsp.mkdir(path.dirname(old), { recursive: true });
      await fsp.rename(c.to, old);
    }
    await safeCopy(c.from, c.to);
    job.done++;
  }
}

const day = (time) => {
  const d = new Date(time);
  const p = (n) => String(n).padStart(2, '0');
  return { year: String(d.getFullYear()), date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` };
};

// Importation : carte -> Photos/année/année-mois-jour. La carte n'est pas modifiée.
async function planImport(cardDir, photosDir) {
  const copies = [];
  const folders = new Set();
  let already = 0;
  let bytes = 0;
  for (const shot of await photos.listShots(cardDir)) {
    const { year, date } = day(shot.time);
    const folder = path.join(photosDir, year, date);
    for (const from of shot.files) {
      const size = (await fsp.stat(from)).size;
      let to = path.join(folder, path.basename(from));
      const there = await statOrNull(to);
      const trashed = await statOrNull(path.join(folder, photos.TRASH, path.basename(from)));
      if (there?.size === size || trashed?.size === size) { already++; continue; }
      if (there) to = await freeName(to);
      copies.push({ from, to });
      folders.add(folder);
      bytes += size;
    }
  }
  return { copies, already, bytes, folders: [...folders] };
}

// Sauvegarde : copie ce qui manque. Une version remplacée est mise de côté, jamais écrasée.
async function planBackup(source, target) {
  if (isInside(source, target) || isInside(target, source)) {
    throw new Error('Le dossier de sauvegarde doit être séparé du dossier des photos.');
  }
  const copies = [];
  let bytes = 0;
  for (const from of await photos.walk(source)) {
    if (from.endsWith('.copie-en-cours')) continue;
    const rel = path.relative(source, from);
    const to = path.join(target, rel);
    const [a, b] = [await fsp.stat(from), await statOrNull(to)];
    if (b && b.size === a.size && a.mtimeMs - b.mtimeMs < 2000) continue;
    copies.push({ from, to, keepOld: b ? path.join(target, photos.OLD, rel) : null });
    bytes += a.size;
  }
  return { copies, bytes };
}

// Tri : les vues écartées partent dans « À jeter ». Renvoie de quoi annuler.
async function setAside(folder, files) {
  const moves = [];
  for (const from of files) {
    if (!isInside(folder, from)) throw new Error('Fichier hors du dossier trié.');
    const to = await freeName(path.join(folder, photos.TRASH, path.relative(folder, from)));
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.rename(from, to);
    moves.push({ from, to });
  }
  return moves;
}

async function undo(moves) {
  for (const m of [...moves].reverse()) await fsp.rename(m.to, await freeName(m.from));
}

// Taille de chaque sous-dossier ; les liens et raccourcis système ne sont pas suivis.
async function folderSize(dir, cache, job) {
  if (cache.has(dir)) return cache.get(dir);
  let total = 0;
  let entries = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { /* dossier protégé */ }
  const files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) total += await folderSize(full, cache, job);
    else if (e.isFile()) files.push(full);
  }
  for (let i = 0; i < files.length; i += 64) {
    const sizes = await Promise.all(files.slice(i, i + 64).map((f) => fsp.lstat(f).then((s) => s.size, () => 0)));
    total += sizes.reduce((a, b) => a + b, 0);
  }
  if (job) { job.done += files.length; job.label = dir; }
  cache.set(dir, total);
  return total;
}

async function explore(dir, cache, job) {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const items = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) items.push({ name: e.name, path: full, dir: true, size: await folderSize(full, cache, job) });
    else if (e.isFile()) items.push({ name: e.name, path: full, dir: false, size: (await statOrNull(full))?.size || 0 });
  }
  items.sort((a, b) => b.size - a.size);
  return { path: dir, total: items.reduce((a, b) => a + b.size, 0), items: items.slice(0, 60), more: Math.max(0, items.length - 60) };
}

module.exports = { isInside, planImport, planBackup, runCopies, setAside, undo, checkSpace, explore };
