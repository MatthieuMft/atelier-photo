// L'atelier : petit serveur local (aucune connexion extérieure) et fenêtre sans barre d'adresse.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const photos = require('./lib/photos');
const actions = require('./lib/actions');
const library = require('./lib/library');
const duplicates = require('./lib/duplicates');
const adobe = require('./lib/adobe');
const windows = require('./lib/windows');

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const DEMO = process.argv.includes('--demo');
// Lancé directement (démonstration) ou chargé par l'application Windows (main.js).
const APP = require.main !== module;
const OPEN = !APP && !process.argv.includes('--no-open');
const KEY = arg('key') || crypto.randomBytes(24).toString('hex');
const DATA = process.env.ATELIER_DATA || path.join(__dirname, DEMO ? 'donnees-demo' : 'donnees');
const CONFIG = path.join(DATA, 'reglages.json');
const INDEX = path.join(DATA, 'index-photos.json');
const APPDATA = process.env.ATELIER_APPDATA || (DEMO ? path.join(DATA, 'AppData') : process.env.APPDATA || '');
const PROGRAMS = process.env.ATELIER_PROGRAMS || (DEMO ? path.join(DATA, 'Programmes') : process.env.ProgramFiles || '');

const defaults = {
  photosDir: DEMO ? path.join(DATA, 'Photos') : process.env.ATELIER_PHOTOS || path.join(os.homedir(), 'Pictures'),
  backupDir: DEMO ? path.join(DATA, 'Disque externe') : '',
  backupId: '',
  lastBackup: null,
  extraDirs: [],
  autoBackup: !DEMO,
  background: false,
  photoshop: '',
};

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
const writeJson = (file, value) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 1)); };

const config = { ...defaults, ...readJson(CONFIG, {}) };
const saveConfig = () => writeJson(CONFIG, config);

const cards = () => (DEMO ? [path.join(DATA, 'Carte SD', 'DCIM')] : windows.cards()).filter((c) => fs.existsSync(c));

// Dossiers choisis à la main dans la fenêtre Windows.
const picked = { import: new Set(), sort: new Set() };
const sources = () => [...cards(), ...picked.import];
// Là où se trouvent les photos : le dossier principal d'abord.
const roots = () => [config.photosDir, ...config.extraDirs];

// Coups de cœur : simple liste de fichiers, les photos ne bougent pas.
const FAVORITES = path.join(DATA, 'coups-de-coeur.json');
let favorites = readJson(FAVORITES, []);
const readable = (file) => favorites.includes(file)
  || [...roots(), ...sources(), ...picked.sort].some((root) => actions.isInside(root, file));

// Le mot de bienvenue reste sur ce PC (jamais dans le programme publié). Sans message, rien ne s'affiche.
const GIFT = path.join(DATA, 'cadeau');
const GIFT_PHOTO = path.join(GIFT, 'photo.jpg');
const draft = () => ({ message: '', de: '', ...readJson(path.join(GIFT, 'mot.json'), {}), photo: fs.existsSync(GIFT_PHOTO) });
const gift = () => (draft().message.trim() ? draft() : null);

// --- Travaux longs (copies, analyse de dossiers) -----------------------------------------
const jobs = new Map();
let copying = false;

function newJob(work) {
  const job = { id: crypto.randomUUID(), done: 0, total: 0, label: '', finished: false, error: null, result: null };
  jobs.set(job.id, job);
  work(job).then((r) => { job.result = r ?? null; }, (e) => { job.error = e.message; }).finally(() => { job.finished = true; job.at = Date.now(); });
  return job;
}
const startJob = (work) => ({ job: newJob(work).id });

function copyJob(work) {
  if (copying) throw new Error('Une copie est déjà en cours (sauvegarde ou importation). Réessaie dans un instant.');
  copying = true;
  return newJob((job) => work(job).finally(() => { copying = false; }));
}

// --- Photothèque : index pour la recherche, le calendrier et la photo souvenir -----------
let index = null;
let shots = null;
let indexing = false;
let stale = true;
let indexedAt = 0;
const indexProgress = { done: 0, total: 0 };

async function buildIndex() {
  if (indexing || !stale) return;
  indexing = true;
  stale = false;
  try {
    index = await library.buildIndex(roots(), config.backupDir ? [config.backupDir] : [], readJson(INDEX, {}), indexProgress);
    shots = null;
    indexedAt = Date.now();
    writeJson(INDEX, index);
  } catch { /* on réessaiera */ } finally {
    indexing = false;
    if (stale) buildIndex();
  }
}

function allShots() {
  if (!index) index = readJson(INDEX, null);
  // Des photos ont pu arriver sans passer par L'atelier.
  if (!indexing && Date.now() - indexedAt > 60000) stale = true;
  buildIndex();
  shots ||= library.toShots(index || {}, roots());
  return shots;
}

function changed() {
  stale = true;
  sizeCache.clear();
  buildIndex();
}

function memory(skip) {
  const all = allShots();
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
  const { file, time } = from[Math.floor(Math.random() * from.length)];
  return { file, time, kind };
}

// --- Sauvegarde --------------------------------------------------------------------------
// Un petit fichier dans le dossier de sauvegarde permet de reconnaître le bon disque.
const MARK = '.atelier-sauvegarde';

function markBackup() {
  if (!config.backupDir || !fs.existsSync(config.backupDir)) return;
  const id = config.backupId || crypto.randomUUID();
  try { fs.writeFileSync(path.join(config.backupDir, MARK), id); } catch { return; /* disque protégé */ }
  config.backupId = id;
  saveConfig();
}

// Le dossier de sauvegarde s'il est branché, même si Windows lui a donné une autre lettre.
function findBackup() {
  if (!config.backupDir) return '';
  // Disque choisi avec une version précédente, pas encore marqué.
  if (!config.backupId) markBackup();
  if (!config.backupId) return '';
  const matches = (dir) => { try { return fs.readFileSync(path.join(dir, MARK), 'utf8') === config.backupId; } catch { return false; } };
  if (matches(config.backupDir)) return config.backupDir;
  const relative = path.relative(path.parse(config.backupDir).root, config.backupDir);
  for (const letter of 'DEFGHIJKLMNOPQRSTUVWXYZ') {
    const dir = path.join(letter + ':\\', relative);
    if (matches(dir)) {
      config.backupDir = dir;
      saveConfig();
      return dir;
    }
  }
  return '';
}

// Les photos, puis les réglages Lightroom et Photoshop.
async function backupPlan() {
  const main = await actions.planBackup(config.photosDir, config.backupDir);
  const settings = await adobe.plan(APPDATA, config.photosDir, config.backupDir);
  return { copies: [...main.copies, ...settings.copies], bytes: main.bytes + settings.bytes, locked: settings.locked, settings };
}

async function copyBackup(job) {
  const plan = await backupPlan();
  await actions.checkSpace(config.backupDir, plan.bytes);
  await actions.runCopies(plan.copies, job);
  adobe.writeOrigins(plan.settings);
  config.lastBackup = Date.now();
  saveConfig();
  return { count: plan.copies.length, locked: plan.locked };
}

// Dès que le disque est branché : on sauvegarde, ou on le propose.
const events = new EventEmitter();
let present = false;
let wanted = false;
let watching = false;
let auto = null;
let proposal = 0;

async function watchDisk() {
  if (watching) return;
  watching = true;
  try {
    const found = Boolean(findBackup());
    if (found && !present) wanted = true;
    if (!found) { wanted = false; proposal = 0; }
    present = found;
    if (!wanted || copying || !fs.existsSync(config.photosDir)) return;
    wanted = false;
    const plan = await backupPlan();
    if (!plan.copies.length) {
      if (!plan.locked.length) { config.lastBackup = Date.now(); saveConfig(); }
    } else if (!config.autoBackup) {
      proposal = plan.copies.length;
      events.emit('backup', { state: 'propose', count: proposal });
    } else if (copying) wanted = true;
    else {
      auto = copyJob(copyBackup);
      events.emit('backup', { state: 'start', count: plan.copies.length });
      const timer = setInterval(() => {
        if (!auto.finished) return;
        clearInterval(timer);
        events.emit('backup', auto.error ? { state: 'error', message: auto.error } : { state: 'done', count: auto.result.count });
      }, 500);
    }
  } catch { /* disque retiré pendant la vérification */ } finally { watching = false; }
}

// --- Tri ---------------------------------------------------------------------------------
const history = [];
const sortRoots = (folders) => {
  if (!folders?.length) throw new Error('Choisis un dossier à trier.');
  return folders.map((folder) => {
    if (!roots().some((r) => actions.isInside(r, folder)) && !picked.sort.has(folder)) throw new Error('Choisis ce dossier avec le bouton prévu.');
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

// --- Doublons ----------------------------------------------------------------------------
let doubles = [];
let doubleMoves = [];

// Un disque système ou le dossier personnel entier ne sont pas des dossiers de photos :
// les doublons pourraient y déplacer des fichiers de programmes.
function checkPhotoFolder(folder) {
  const system = ['SystemRoot', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'APPDATA', 'LOCALAPPDATA'].map((k) => process.env[k]).filter(Boolean);
  if (!DEMO && !process.env.ATELIER_ESSAI && (actions.isInside(folder, os.homedir()) || system.some((s) => actions.isInside(s, folder)))) {
    throw new Error('Choisis un dossier de photos, pas un disque ou un dossier système entier.');
  }
}

// --- API ---------------------------------------------------------------------------------
const sizeCache = new Map();
const photoshop = () => (config.photoshop && fs.existsSync(config.photoshop) ? config.photoshop : adobe.findPhotoshop(PROGRAMS));

const api = {
  'GET /api/home': async (q) => {
    const found = memory(q.get('skip'));
    const disk = windows.drives().find((d) => path.resolve(config.photosDir).toUpperCase().startsWith(d.root));
    return { ...config, name: 'Toto', version: require('./package.json').version, demo: DEMO, indexing, photoCount: shots?.length || 0, disk, memory: found, cards: cards() };
  },
  'GET /api/status': async () => ({
    auto: auto && { running: !auto.finished, done: auto.done, total: auto.total, error: auto.error, count: auto.result?.count || 0, locked: auto.result?.locked || [], at: auto.at || 0 },
    proposal,
  }),
  'POST /api/pick': async (_, body) => {
    if (body.setting === 'photoshop') {
      const program = await windows.pickProgram();
      if (program) { config.photoshop = program; saveConfig(); }
      return { folder: program };
    }
    const folder = (DEMO && arg('pick')) || await windows.pickFolder(config.photosDir);
    if (!folder) return { folder };
    if (body.setting === 'import') {
      if (actions.isInside(config.photosDir, folder)) throw new Error('Ces photos sont déjà sur l’ordinateur : passe au tri.');
      picked.import.add(folder);
    }
    if (body.setting === 'sort') picked.sort.add(folder);
    if (body.setting === 'extraDir') {
      checkPhotoFolder(folder);
      if (roots().some((r) => actions.isInside(r, folder))) throw new Error('Ce dossier est déjà pris en compte.');
      config.extraDirs.push(folder);
      saveConfig();
      changed();
    }
    if (body.setting === 'photosDir') {
      checkPhotoFolder(folder);
      config.photosDir = folder;
      config.extraDirs = config.extraDirs.filter((d) => !actions.isInside(folder, d));
      saveConfig();
      index = {};
      shots = null;
      changed();
    }
    if (body.setting === 'backupDir') {
      if (actions.isInside(config.photosDir, folder) || actions.isInside(folder, config.photosDir)) throw new Error('Le dossier de sauvegarde doit être séparé du dossier des photos.');
      Object.assign(config, { backupDir: folder, backupId: '', lastBackup: null });
      markBackup();
      present = true;
    }
    return { folder };
  },
  'POST /api/settings': async (_, body) => {
    if (typeof body.autoBackup === 'boolean') { config.autoBackup = body.autoBackup; present = false; proposal = 0; }
    if (typeof body.background === 'boolean') { config.background = body.background; events.emit('background', config.background); }
    if (body.removeDir) { config.extraDirs = config.extraDirs.filter((d) => d !== body.removeDir); changed(); }
    saveConfig();
    return {};
  },
  'GET /api/config': async () => ({
    ...config, app: APP, demo: DEMO, version: require('./package.json').version, photoshopFound: photoshop(),
  }),
  'GET /api/cards': async () => ({ cards: sources(), photosDir: config.photosDir }),
  'POST /api/import/plan': async (_, body) => {
    const card = sources().find((c) => c === body.card);
    if (!card) throw new Error('Carte introuvable. Vérifie qu’elle est bien insérée.');
    const plan = await actions.planImport(card, config.photosDir);
    const fresh = new Map(plan.copies.filter((c) => photos.isPhoto(c.from)).map((c) => [c.from.slice(0, -path.extname(c.from).length), c.from]));
    return { count: plan.copies.length, photos: fresh.size, samples: [...fresh.values()].slice(0, 12), bytes: plan.bytes, days: plan.days };
  },
  'POST /api/import/run': async (_, body) => {
    const card = sources().find((c) => c === body.card);
    if (!card) throw new Error('Carte introuvable.');
    return {
      job: copyJob(async (job) => {
        const plan = await actions.planImport(card, config.photosDir, body.names || {});
        await actions.checkSpace(config.photosDir, plan.bytes);
        await actions.runCopies(plan.copies, job);
        changed();
        return { count: plan.copies.length, folders: plan.folders };
      }).id,
    };
  },
  'GET /api/sort/groups': async (q) => {
    const list = [];
    for (const folder of sortRoots(q.getAll('folder'))) list.push(...await photos.listShots(folder));
    return { groups: photos.groupShots(list.sort((a, b) => a.time - b.time), 4) };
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
    changed();
    return { trash };
  },
  'POST /api/sort/undo': async (_, body) => {
    const at = history.map((h) => h.key).lastIndexOf(sortRoots(body.folders).join('|'));
    const [last] = at < 0 ? [] : history.splice(at, 1);
    if (last) await actions.undo(last.moves);
    changed();
    return { undone: Boolean(last) };
  },
  'GET /api/backup': async (q) => {
    const { outside, source, target } = backupPaths(q.get('folder'));
    const ready = Boolean(findBackup());
    let pending = null;
    let locked = [];
    if (ready && fs.existsSync(source)) {
      const plan = outside ? await actions.planBackup(source, target) : await backupPlan();
      pending = { count: plan.copies.length, bytes: plan.bytes };
      locked = plan.locked || [];
    }
    return { ...config, outside, source, ready, pending, locked, running: copying && auto && !auto.finished ? auto.id : null };
  },
  'POST /api/backup/run': async (_, body) => {
    if (!findBackup()) throw new Error('Branche d’abord ton disque de sauvegarde.');
    const { outside, source, target } = backupPaths(body.folder);
    proposal = 0;
    return {
      job: copyJob(async (job) => {
        if (!outside) return copyBackup(job);
        const plan = await actions.planBackup(source, target);
        await actions.checkSpace(config.backupDir, plan.bytes);
        await actions.runCopies(plan.copies, job);
        return { count: plan.copies.length, locked: [] };
      }).id,
    };
  },
  'GET /api/search': async (q) => {
    const list = allShots();
    const result = library.search(list, Object.fromEntries(q), Number(q.get('limit')) || 120);
    return { ...result, facets: library.facets(list), indexing, progress: indexProgress };
  },
  'GET /api/calendar': async (q) => ({ ...library.calendar(allShots(), q.get('year') || ''), indexing, progress: indexProgress }),
  'POST /api/retouch': async (_, body) => {
    const file = path.resolve(body.file);
    if (!(photos.isPhoto(file) && readable(file) && fs.existsSync(file))) throw new Error('Photo introuvable.');
    // S'il existe un RAW de cette prise, c'est lui qu'on retouche.
    const stem = path.parse(file).name.toLowerCase();
    const raw = fs.readdirSync(path.dirname(file)).find((n) => path.parse(n).name.toLowerCase() === stem && photos.RAW.has(path.extname(n).toLowerCase()));
    const opened = raw ? path.join(path.dirname(file), raw) : file;
    const program = photoshop();
    if (!program) throw new Error('Photoshop introuvable. Indique son emplacement dans les Réglages.');
    if (!DEMO) await windows.launch(program, opened);
    return { opened: path.basename(opened), demo: DEMO };
  },
  'GET /api/adobe': async () => ({
    folders: adobe.settingsFolders(APPDATA),
    catalogs: adobe.catalogs(APPDATA, config.photosDir).map((file) => ({ file, open: fs.existsSync(file + '.lock') })),
    backupDir: config.backupDir, ready: Boolean(findBackup()), target: config.backupDir && path.join(config.backupDir, adobe.FOLDER),
  }),
  'POST /api/duplicates/search': async () => startJob(async (job) => {
    doubles = await duplicates.find(roots().filter((r) => fs.existsSync(r)), config.backupDir ? [config.backupDir] : [], job);
    return {
      groups: doubles.slice(0, 50),
      total: doubles.length,
      files: doubles.reduce((a, g) => a + g.files.length - 1, 0),
      bytes: doubles.reduce((a, g) => a + g.size * (g.files.length - 1), 0),
    };
  }),
  'POST /api/duplicates/set-aside': async (_, body) => {
    if (copying) throw new Error('Une copie est en cours : réessaie quand elle sera finie.');
    const moves = [];
    try {
      for (const { id, keep } of body.choices) {
        const group = doubles.find((g) => g.id === id);
        if (group) moves.push(...await duplicates.setAside(group, keep));
      }
    } finally {
      if (moves.length) doubleMoves.push(moves);
      changed();
    }
    const trash = new Set(moves.map((m) => m.to.slice(0, m.to.indexOf(path.sep + photos.TRASH + path.sep) + photos.TRASH.length + 1)));
    return { count: moves.length, trash: [...trash] };
  },
  'POST /api/duplicates/undo': async () => {
    const moves = doubleMoves.pop();
    if (moves) await actions.undo(moves);
    changed();
    return { count: moves?.length || 0 };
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
};

// --- Serveur -----------------------------------------------------------------------------
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
let lastSeen = Date.now();

const send = (res, status, type, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
};

// Vignette fournie par Windows dans l'application ; sinon l'image entière.
async function image(file, small) {
  const thumbnail = small && await windows.thumbnail?.(file);
  return thumbnail ? { type: 'image/jpeg', data: thumbnail } : photos.preview(file);
}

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
      const found = readable(file) && photos.isPhoto(file) ? await image(file, url.searchParams.has('small')) : null;
      return found ? send(res, 200, found.type, found.data, { 'Cache-Control': 'private, max-age=600' }) : send(res, 404, 'text/plain', 'Aperçu indisponible');
    }
    if (url.pathname === '/gift-photo' && fs.existsSync(GIFT_PHOTO)) return send(res, 200, 'image/jpeg', fs.readFileSync(GIFT_PHOTO));
    const handler = api[`${req.method} ${url.pathname}`];
    if (handler) {
      if (req.method === 'POST' && req.headers['x-atelier'] !== '1') return send(res, 403, 'text/plain', 'Refusé');
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) raw += chunk;
      return send(res, 200, 'application/json', JSON.stringify(await handler(url.searchParams, raw ? JSON.parse(raw) : {})));
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (['index.html', 'app.css', 'app.js', 'library.js'].includes(name)) {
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
exports.events = events;
exports.config = config;

server.listen(Number(arg('port')) || 0, '127.0.0.1', () => {
  setTimeout(watchDisk, 3000);
  setInterval(watchDisk, 5000);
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
