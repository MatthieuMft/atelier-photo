// Lightroom et Photoshop : où ils rangent leurs réglages, et comment les copier.
const fs = require('fs');
const path = require('path');
const actions = require('./actions');

const FOLDER = 'Réglages Adobe';
const SKIP = /(^|[\\/])(cache[^\\/]*|logs?|autorecover|gpu|previews|crash ?reports?)([\\/]|$)/i;

const list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };

// Le Photoshop le plus récent installé ; la version complète passe avant Elements et la bêta.
function findPhotoshop(programs) {
  const base = path.join(programs || '', 'Adobe');
  const found = [];
  for (const entry of list(base)) {
    if (!entry.isDirectory() || !/^Adobe Photoshop/i.test(entry.name)) continue;
    const exe = ['Photoshop.exe', 'PhotoshopElementsEditor.exe'].map((n) => path.join(base, entry.name, n)).find((p) => fs.existsSync(p));
    if (exe) found.push({ exe, name: entry.name, second: /elements|beta/i.test(entry.name) ? 1 : 0 });
  }
  found.sort((a, b) => a.second - b.second || b.name.localeCompare(a.name, 'fr', { numeric: true }));
  return found[0]?.exe || '';
}

// Catalogues Lightroom : ceux que cite Lightroom, et ceux rangés près des photos.
function catalogs(appData, photosDir) {
  const found = new Map();
  const add = (file) => {
    if (/[\\/]backups[\\/]/i.test(file) || !fs.existsSync(file)) return;
    found.set(path.resolve(file).toLowerCase(), path.resolve(file));
  };
  const prefs = path.join(appData, 'Adobe', 'Lightroom', 'Preferences');
  for (const entry of list(prefs)) {
    if (!entry.name.endsWith('.agprefs')) continue;
    const text = fs.readFileSync(path.join(prefs, entry.name), 'utf8');
    for (const match of text.match(/[A-Za-z]:[\\/][^"\r\n]*?\.lrcat/g) || []) add(match.replace(/\\+/g, '\\'));
  }
  const look = (dir, depth) => {
    for (const entry of list(dir)) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.lrcat')) add(full);
      else if (entry.isDirectory() && depth > 0 && !entry.name.endsWith('.lrdata')) look(full, depth - 1);
    }
  };
  look(photosDir, 2);
  return [...found.values()];
}

function settingsFolders(appData) {
  const base = path.join(appData, 'Adobe');
  const names = ['Lightroom', 'CameraRaw', ...list(base).filter((e) => e.isDirectory() && /^Adobe Photoshop/i.test(e.name)).map((e) => e.name)];
  return names.map((name) => ({ name, dir: path.join(base, name) })).filter((s) => fs.existsSync(s.dir));
}

// Ce qu'il faut copier vers `backupDir`. Pour ces fichiers, on garde la dernière version et la précédente.
async function plan(appData, photosDir, backupDir) {
  const target = path.join(backupDir, FOLDER);
  const copies = [];
  const locked = [];
  let bytes = 0;
  const add = (part) => { copies.push(...part.copies); bytes += part.bytes; };
  const origins = [];
  for (const { name, dir } of settingsFolders(appData)) {
    origins.push(`${name} : ${dir}`);
    add(await actions.planBackup(dir, path.join(target, name), { skip: SKIP, rotate: true }));
  }
  for (const catalog of catalogs(appData, photosDir)) {
    // Rangé avec les photos : la sauvegarde des photos le copie déjà.
    if (actions.isInside(photosDir, catalog)) continue;
    if (fs.existsSync(catalog + '.lock')) { locked.push(path.basename(catalog)); continue; }
    const folder = path.join('Catalogues', `${path.basename(path.dirname(catalog))} - ${path.basename(catalog, '.lrcat')}`);
    origins.push(`${folder} : ${catalog}`);
    add(await actions.planFile(catalog, path.join(target, folder, path.basename(catalog)), path.join(target, folder, 'précédente', path.basename(catalog))));
    if (fs.existsSync(catalog + '-data')) {
      add(await actions.planBackup(catalog + '-data', path.join(target, folder, path.basename(catalog) + '-data'), { rotate: true }));
    }
  }
  return { copies, bytes, locked, origins, target };
}

// Aide-mémoire pour remettre les fichiers au bon endroit après une panne.
function writeOrigins(result) {
  if (!result.origins.length) return;
  fs.mkdirSync(result.target, { recursive: true });
  fs.writeFileSync(path.join(result.target, 'D’où viennent ces dossiers.txt'), result.origins.join('\r\n') + '\r\n');
}

module.exports = { FOLDER, findPhotoshop, catalogs, settingsFolders, plan, writeOrigins };
