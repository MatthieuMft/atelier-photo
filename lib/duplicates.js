// Doublons : fichiers strictement identiques, comparés octet par octet (empreinte).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const photos = require('./photos');
const actions = require('./actions');

const HEAD = 64 * 1024;

async function fingerprint(file, whole) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file, whole ? {} : { end: HEAD - 1 })) hash.update(chunk);
  return hash.digest('hex');
}

const groupBy = async (list, key) => {
  const groups = new Map();
  for (const item of list) {
    const k = await key(item).catch(() => null);
    if (k === null) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }
  return [...groups.values()].filter((g) => g.length > 1);
};

// Le meilleur exemplaire à garder : dans le dossier principal, sans « (2) » ni « Copie », au chemin le plus court.
function rank(entry, main) {
  const name = path.basename(entry.file);
  return [actions.isInside(main, entry.file) ? 0 : 1, /\(\d+\)|copie|copy/i.test(name) ? 1 : 0, entry.file.length];
}

const compare = (main) => (a, b) => {
  const [x, y] = [rank(a, main), rank(b, main)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.file.localeCompare(b.file);
};

// `roots[0]` est le dossier principal. La sauvegarde est exclue : ses copies sont voulues.
async function find(roots, exclude, job = {}) {
  const seen = new Map();
  for (const root of roots) {
    for (const file of await photos.walk(root)) {
      const id = file.toLowerCase();
      if (photos.isPhoto(file) && !seen.has(id) && !exclude.some((x) => actions.isInside(x, file) && !actions.isInside(x, root))) seen.set(id, { file, root });
    }
    job.label = root;
  }
  const sameSize = await groupBy([...seen.values()], async (e) => { e.size = (await fs.promises.stat(e.file)).size; return e.size || null; });
  job.total = sameSize.reduce((a, g) => a + g.length, 0);
  job.done = 0;
  const groups = [];
  for (const candidates of sameSize) {
    for (const close of await groupBy(candidates, (e) => fingerprint(e.file, false))) {
      for (const identical of await groupBy(close, (e) => fingerprint(e.file, true))) groups.push(identical.sort(compare(roots[0])));
    }
    job.done += candidates.length;
    job.label = path.basename(candidates[0].file);
  }
  return groups
    .map((files) => ({ id: crypto.randomUUID(), size: files[0].size, files: files.map(({ file, root }) => ({ file, root })) }))
    .sort((a, b) => b.size * (b.files.length - 1) - a.size * (a.files.length - 1));
}

// Met de côté tous les exemplaires sauf `keep`, avec leur fichier .xmp s'il ne sert à personne d'autre.
async function setAside(group, keep) {
  if (!group.files.some((f) => f.file === keep)) throw new Error('Exemplaire à garder introuvable.');
  const kept = await fs.promises.stat(keep).catch(() => null);
  if (kept?.size !== group.size) throw new Error('Les fichiers ont changé : relance la recherche.');
  const moves = [];
  for (const { file, root } of group.files) {
    if (file === keep) continue;
    const stat = await fs.promises.stat(file).catch(() => null);
    if (stat?.size !== group.size) continue;
    const stem = file.slice(0, -path.extname(file).length);
    const others = (await fs.promises.readdir(path.dirname(file))).filter((n) => photos.isPhoto(n)
      && n.toLowerCase() !== path.basename(file).toLowerCase() && path.parse(n).name.toLowerCase() === path.basename(stem).toLowerCase());
    const sidecar = stem + '.xmp';
    const files = !others.length && fs.existsSync(sidecar) ? [file, sidecar] : [file];
    moves.push(...await actions.setAside(root, files));
  }
  return moves;
}

module.exports = { find, setAside };
