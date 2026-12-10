// L'atelier : petit serveur local (aucune connexion extérieure) et fenêtre sans barre d'adresse.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const photos = require('./lib/photos');
const actions = require('./lib/actions');
const windows = require('./lib/windows');

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const DEMO = process.argv.includes('--demo');
// Lancé directement (démonstration) ou chargé par l'application Windows (main.js).
const OPEN = require.main === module && !process.argv.includes('--no-open');
const KEY = arg('key') || crypto.randomBytes(24).toString('hex');
const DATA = process.env.ATELIER_DATA || path.join(__dirname, DEMO ? 'donnees-demo' : 'donnees');
const CONFIG = path.join(DATA, 'reglages.json');
const INDEX = path.join(DATA, 'index-photos.json');

const defaults = DEMO
  ? { name: 'Papa', photosDir: path.join(DATA, 'Photos'), backupDir: path.join(DATA, 'Disque externe'), lastBackup: null }
  : { name: 'Papa', photosDir: process.env.ATELIER_PHOTOS || path.join(os.homedir(), 'Pictures'), backupDir: '', lastBackup: null };

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
const writeJson = (file, value) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 1)); };

const config = { ...defaults, ...readJson(CONFIG, {}) };
const saveConfig = () => writeJson(CONFIG, config);

const cards = () => (DEMO ? [path.join(DATA, 'Carte SD', 'DCIM')] : windows.cards()).filter((c) => fs.existsSync(c));

// Dossiers choisis à la main dans la fenêtre Windows.
const picked = { import: new Set(), sort: new Set() };
const sources = () => [...cards(), ...picked.import];

// Coups de cœur : simple liste de fichiers, les photos ne bougent pas.
const FAVORITES = path.join(DATA, 'coups-de-coeur.json');
let favorites = readJson(FAVORITES, []);
const readable = (file) => favorites.includes(file)
  || [config.photosDir, ...sources(), ...picked.sort].some((root) => actions.isInside(root, file));

// Le mot de bienvenue reste sur ce PC (jamais dans le programme publié). Sans message, rien ne s'affiche.
const GIFT = path.join(DATA, 'cadeau');
const GIFT_PHOTO = path.join(GIFT, 'photo.jpg');
const draft = () => ({ message: '', de: '', ...readJson(path.join(GIFT, 'mot.json'), {}), photo: fs.existsSync(GIFT_PHOTO) });
const gift = () => (draft().message.trim() ? draft() : null);

// --- Travaux longs (copies, analyse de dossiers) -----------------------------------------
const jobs = new Map();
let copying = false;

function startJob(work) {
  const job = { id: crypto.randomUUID(), done: 0, total: 0, label: '', finished: false, error: null, result: null };
  jobs.set(job.id, job);
  work(job).then((r) => { job.result = r ?? null; }, (e) => { job.error = e.message; }).finally(() => { job.finished = true; });
  return { job: job.id };
}

function startCopy(work) {
  if (copying) throw new Error('Une copie est déjà en cours.');
  copying = true;
  return startJob((job) => work(job).finally(() => { copying = false; }));
}

// --- Index des dates, pour la photo souvenir ---------------------------------------------
let index = null;
let indexing = false;

async function buildIndex() {
  if (indexing) return;
  indexing = true;
  try {
    const known = readJson(INDEX, {});
    const next = {};
    for (const file of (await photos.walk(config.photosDir)).filter(photos.isPhoto)) {
      try {
        const mtime = (await fs.promises.stat(file)).mtimeMs;
        next[file] = known[file]?.mtime === mtime ? known[file] : { mtime, time: (await photos.readMeta(file)).time };
      } catch { /* fichier illisible : ignoré */ }
    }
    index = next;
    writeJson(INDEX, next);
  } finally { indexing = false; }
}

function memory(skip) {
  const all = Object.entries(index || {}).map(([file, v]) => ({ file, time: v.time }));
  const now = new Date();
  const distance = (t) => {
    const d = new Date(t);
    const same = new Date(now.getFullYear(), d.getMonth(), d.getDate());
    const days = Math.abs(same - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000;
    return Math.min(days, 365 - days);
  };
  const past = all.filter((p) => new Date(p.time).getFullYear() < now.getFullYear());
  let pool = past.filter((p) => distance(p.time) < 0.5);
  let kind = 'day';
  if (!pool.length) { pool = past.filter((p) => distance(p.time) <= 7); kind = 'week'; }
  if (!pool.length) { pool = all; kind = 'any'; }
  if (!pool.length) return null;
  const others = pool.filter((p) => p.file !== skip);
  const from = others.length ? others : pool;
  return { ...from[Math.floor(Math.random() * from.length)], kind };
}

// --- Tri ---------------------------------------------------------------------------------
const history = [];
const sortRoots = (folders) => {
  if (!folders?.length) throw new Error('Choisis un dossier à trier.');
  return folders.map((folder) => {
    if (!actions.isInside(config.photosDir, folder) && !picked.sort.has(folder)) throw new Error('Choisis ce dossier avec le bouton prévu.');
    return path.resolve(folder);
  });
};

// Les photos sont sauvegardées telles quelles ; un dossier pris ailleurs va dans « Autres dossiers ».
function backupPaths(folder) {
  const outside = Boolean(folder) && !actions.isInside(config.photosDir, folder);
  if (!outside) return { outside, source: config.photosDir, target: config.backupDir };
  const [source] = sortRoots([folder]);
  const name = path.basename(source) || 'Disque ' + source[0];
  return { outside, source, target: path.join(config.backupDir, 'Autres dossiers', name) };
}

// --- API ---------------------------------------------------------------------------------
const sizeCache = new Map();

const api = {
  'GET /api/home': async (q) => {
    if (!index) { index = readJson(INDEX, null); buildIndex(); }
    const disk = windows.drives().find((d) => path.resolve(config.photosDir).toUpperCase().startsWith(d.root));
    return { ...config, version: require('./package.json').version, demo: DEMO, indexing, photoCount: Object.keys(index || {}).length, disk, memory: memory(q.get('skip')), cards: cards() };
  },
  'POST /api/settings': async (_, body) => {
    if (typeof body.name === 'string') config.name = body.name.trim().slice(0, 40) || 'Papa';
    saveConfig();
    return config;
  },
  'POST /api/pick': async (_, body) => {
    const folder = (DEMO && arg('pick')) || await windows.pickFolder(config.photosDir);
    if (!folder) return { folder };
    if (body.setting === 'import') {
      if (actions.isInside(config.photosDir, folder)) throw new Error('Ces photos sont déjà sur l’ordinateur : passe au tri.');
      picked.import.add(folder);
    }
    if (body.setting === 'sort') picked.sort.add(folder);
    if (['photosDir', 'backupDir'].includes(body.setting)) {
      config[body.setting] = folder;
      if (body.setting === 'photosDir') { index = null; fs.rmSync(INDEX, { force: true }); }
      if (body.setting === 'backupDir') config.lastBackup = null;
      saveConfig();
    }
    return { folder };
  },
  'GET /api/cards': async () => ({ cards: sources(), photosDir: config.photosDir }),
  'POST /api/import/plan': async (_, body) => {
    const card = sources().find((c) => c === body.card);
    if (!card) throw new Error('Carte introuvable. Vérifie qu’elle est bien insérée.');
    const plan = await actions.planImport(card, config.photosDir);
    const fresh = new Map(plan.copies.filter((c) => photos.isPhoto(c.from)).map((c) => [c.from.slice(0, -path.extname(c.from).length), c.from]));
    return { count: plan.copies.length, photos: fresh.size, samples: [...fresh.values()].slice(0, 12), bytes: plan.bytes };
  },
  'POST /api/import/run': async (_, body) => {
    const card = sources().find((c) => c === body.card);
    if (!card) throw new Error('Carte introuvable.');
    return startCopy(async (job) => {
      const plan = await actions.planImport(card, config.photosDir);
      await actions.checkSpace(config.photosDir, plan.bytes);
      await actions.runCopies(plan.copies, job);
      index = null;
      sizeCache.clear();
      return { count: plan.copies.length, folders: plan.folders };
    });
  },
  'GET /api/sort/groups': async (q) => {
    const shots = [];
    for (const folder of sortRoots(q.getAll('folder'))) shots.push(...await photos.listShots(folder));
    return { groups: photos.groupShots(shots.sort((a, b) => a.time - b.time), 4) };
  },
  'POST /api/sort/set-aside': async (_, body) => {
    const folders = sortRoots(body.folders);
    const moves = [];
    const trash = [];
    for (const folder of folders) {
      const files = (await photos.listShots(folder)).filter((s) => body.reject.includes(s.main)).flatMap((s) => s.files);
      if (!files.length) continue;
      moves.push(...await actions.setAside(folder, files));
      trash.push(path.join(folder, photos.TRASH));
    }
    if (moves.length) history.push({ key: folders.join('|'), moves });
    sizeCache.clear();
    index = null;
    return { trash };
  },
  'POST /api/sort/undo': async (_, body) => {
    const at = history.map((h) => h.key).lastIndexOf(sortRoots(body.folders).join('|'));
    const [last] = at < 0 ? [] : history.splice(at, 1);
    if (last) await actions.undo(last.moves);
    sizeCache.clear();
    index = null;
    return { undone: Boolean(last) };
  },
  'GET /api/backup': async (q) => {
    const { outside, source, target } = backupPaths(q.get('folder'));
    const ready = Boolean(config.backupDir) && fs.existsSync(path.parse(config.backupDir).root);
    let pending = null;
    if (ready && fs.existsSync(source)) {
      const plan = await actions.planBackup(source, target);
      pending = { count: plan.copies.length, bytes: plan.bytes };
    }
    return { ...config, outside, source, ready, pending };
  },
  'POST /api/backup/run': async (_, body) => {
    if (!config.backupDir) throw new Error('Choisis d’abord le dossier de sauvegarde.');
    const { outside, source, target } = backupPaths(body.folder);
    return startCopy(async (job) => {
      const plan = await actions.planBackup(source, target);
      await actions.checkSpace(config.backupDir, plan.bytes);
      await actions.runCopies(plan.copies, job);
      if (!outside) {
        config.lastBackup = Date.now();
        saveConfig();
      }
      return { count: plan.copies.length };
    });
  },
  'GET /api/drives': async () => ({ drives: windows.drives(), home: DEMO ? DATA : os.homedir() }),
  'POST /api/explore': async (_, body) => {
    if (body.refresh) sizeCache.clear();
    return startJob((job) => actions.explore(path.resolve(body.path), sizeCache, job));
  },
  'GET /api/job': async (q) => jobs.get(q.get('id')) || { finished: true, error: 'Travail introuvable.' },
  'POST /api/open': async (_, body) => {
    if (fs.existsSync(body.path) && fs.statSync(body.path).isDirectory()) windows.open(path.resolve(body.path));
    else throw new Error('Dossier introuvable.');
    return {};
  },
  'GET /api/favorites': async () => ({ favorites: favorites.filter((f) => fs.existsSync(f)) }),
  'POST /api/favorites': async (_, body) => {
    const file = path.resolve(body.file);
    if (body.on && !(photos.isPhoto(file) && readable(file))) throw new Error('Photo introuvable.');
    favorites = favorites.filter((f) => f !== file);
    if (body.on) favorites.push(file);
    writeJson(FAVORITES, favorites);
    return {};
  },
  'GET /api/gift': async () => ({ gift: gift(), draft: draft(), seen: Boolean(config.giftSeen) }),
  'POST /api/gift': async (_, body) => {
    fs.mkdirSync(GIFT, { recursive: true });
    fs.writeFileSync(path.join(GIFT, 'mot.json'), JSON.stringify({ message: String(body.message || '').slice(0, 2000), de: String(body.de || '').slice(0, 80) }));
    // Un mot modifié s'affichera au prochain lancement.
    config.giftSeen = false;
    saveConfig();
    return {};
  },
  'POST /api/gift/photo': async (_, body) => {
    if (body.remove) fs.rmSync(GIFT_PHOTO, { force: true });
    else {
      const file = await windows.pickImage();
      if (file) {
        fs.mkdirSync(GIFT, { recursive: true });
        fs.copyFileSync(file, GIFT_PHOTO);
      }
    }
    return { photo: fs.existsSync(GIFT_PHOTO) };
  },
  'POST /api/gift/seen': async () => {
    config.giftSeen = true;
    saveConfig();
    return {};
  },
  'POST /api/ping': async () => ({}),
};

// --- Serveur -----------------------------------------------------------------------------
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
let lastSeen = Date.now();

const send = (res, status, type, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
};

const server = http.createServer(async (req, res) => {
  const { port } = server.address();
  // Seule la fenêtre de L'atelier peut parler au serveur.
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(res, 403, 'text/plain', 'Refusé');
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.searchParams.get('k') === KEY) {
    return send(res, 302, 'text/plain', '', { Location: '/', 'Set-Cookie': `atelier=${KEY}; HttpOnly; SameSite=Strict; Path=/` });
  }
  if (!(req.headers.cookie || '').split('; ').includes(`atelier=${KEY}`)) return send(res, 403, 'text/plain', 'Ouvre L’atelier avec son raccourci.');
  lastSeen = Date.now();
  try {
    if (url.pathname === '/photo') {
      const file = path.resolve(url.searchParams.get('f') || '');
      const image = readable(file) && photos.isPhoto(file) ? await photos.preview(file) : null;
      return image ? send(res, 200, image.type, image.data, { 'Cache-Control': 'private, max-age=600' }) : send(res, 404, 'text/plain', 'Aperçu indisponible');
    }
    if (url.pathname === '/gift-photo' && fs.existsSync(GIFT_PHOTO)) return send(res, 200, 'image/jpeg', fs.readFileSync(GIFT_PHOTO));
    const handler = api[`${req.method} ${url.pathname}`];
    if (handler) {
      if (req.method === 'POST' && req.headers['x-atelier'] !== '1') return send(res, 403, 'text/plain', 'Refusé');
      let raw = '';
      for await (const chunk of req) raw += chunk;
      return send(res, 200, 'application/json', JSON.stringify(await handler(url.searchParams, raw ? JSON.parse(raw) : {})));
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (['index.html', 'app.css', 'app.js'].includes(name)) {
      return send(res, 200, TYPES[path.extname(name)], fs.readFileSync(path.join(__dirname, 'ui', name)));
    }
    send(res, 404, 'text/plain', 'Introuvable');
  } catch (e) {
    send(res, 500, 'application/json', JSON.stringify({ error: e.message }));
  }
});

let announce;
exports.ready = new Promise((resolve) => { announce = resolve; });
exports.isCopying = () => copying;

server.listen(Number(arg('port')) || 0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/?k=${KEY}`;
  announce(url);
  if (!OPEN) return console.log("L'atelier est prêt.");
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean).map((p) => path.join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find((p) => fs.existsSync(p));
  if (edge) spawn(edge, [`--app=${url}`, '--window-size=1200,820'], { detached: true, stdio: 'ignore' }).unref();
  else windows.open(url);
  // Fenêtre fermée : on s'arrête, sauf si une copie est en cours.
  setInterval(() => { if (!copying && Date.now() - lastSeen > 180000) process.exit(0); }, 10000);
});
