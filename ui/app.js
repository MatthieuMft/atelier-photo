// Interface. Les noms de fichiers sont toujours insérés comme du texte, jamais comme du HTML.
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const ICONS = {
  burger: 'M4 6h16M4 12h16M4 18h16',
  home: 'M3 11l9-7 9 7M5 10v10h14V10',
  import: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  sort: 'M4 5h7v7H4zM13 12h7v7h-7zM15 6l2 2 3-4M5 16l4 4M9 16l-4 4',
  backup: 'M4 5h13l3 3v11H4zM8 5v5h7V5M8 19v-5h8v5',
  storage: 'M12 3a9 9 0 109 9h-9zM15 3.5A9 9 0 0120.5 9H15z',
  computer: 'M3 5h18v11H3zM9 20h6M12 16v4',
  favorites: 'M12 20s-8-4.800-8-11a4.500 4.500 0 018-2.800A4.500 4.500 0 0120 9c0 6.200-8 11-8 11z',
  heart: 'M12 20s-8-4.800-8-11a4.500 4.500 0 018-2.800A4.500 4.500 0 0120 9c0 6.200-8 11-8 11z',
  photos: 'M4 6h4l2-2h4l2 2h4v14H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7z',
  settings: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  folder: 'M3 6h6l2 2h10v11H3z',
  search: 'M10.5 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  duplicates: 'M8 8h12v12H8zM4 16V4h12',
  adobe: 'M5 4v8M5 16v4M12 4v3M12 11v9M19 4v10M19 18v2M3 14h4M10 9h4M17 16h4',
  file: 'M6 3h9l4 4v14H6zM15 3v4h4',
};

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name]);
  svg.append(p);
  return svg;
}

async function api(url, body) {
  const options = body === undefined ? {} : { method: 'POST', headers: { 'X-Atelier': '1' }, body: JSON.stringify(body) };
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({ error: 'L’atelier ne répond plus. Ferme la fenêtre et relance-le.' }));
  if (!res.ok || data.error && !url.startsWith('/api/job')) throw new Error(data.error);
  return data;
}

function toast(message) {
  const t = $('toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 4500);
}

const guard = (fn) => async (...args) => { try { await fn(...args); } catch (e) { toast(e.message); } };

const size = (bytes) => {
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
  return `${bytes.toLocaleString('fr-FR', { maximumFractionDigits: bytes < 10 && i ? 1 : 0 })} ${units[i]}`;
};
const longDate = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n, word) => `${n.toLocaleString('fr-FR')} ${word}${n > 1 ? 's' : ''}`;
const photoUrl = (file) => '/photo?f=' + encodeURIComponent(file);
const bar = (ratio) => el('div', { class: 'bar' }, el('div', { style: `width:${Math.min(100, Math.round(ratio * 100))}%` }));
const button = (label, onclick, cls) => el('button', { type: 'button', class: cls, onclick: guard(onclick) }, label);
const card = (...children) => el('section', { class: 'panel' }, ...children);

// Chaque changement de page invalide les réponses encore en route.
let visit = 0;
let keys = null;

function render(title, lead, ...content) {
  $('page').replaceChildren(el('div', { class: 'view' }, el('header', {}, el('h1', {}, title), el('p', { class: 'dim' }, lead)), ...content.filter(Boolean)));
}

async function follow(jobId, onProgress) {
  for (;;) {
    const job = await api('/api/job?id=' + jobId);
    if (job.finished) {
      if (job.error) throw new Error(job.error);
      return job.result;
    }
    onProgress(job);
    await new Promise((r) => setTimeout(r, 350));
  }
}

function progress() {
  const text = el('p', { class: 'dim small' }, 'Préparation…');
  const fill = bar(0);
  return {
    node: card(el('h2', {}, 'Copie en cours'), fill, text, el('p', { class: 'small' }, 'Laisse l’ordinateur allumé et le disque branché.')),
    update(job) {
      fill.firstChild.style.width = job.total ? `${(100 * job.done) / job.total}%` : '0%';
      text.textContent = job.total ? `${job.done} sur ${job.total} — ${job.label}` : 'Préparation…';
    },
  };
}

// ---------------------------------------------------------------- Accueil
async function home(me, skip) {
  const d = await api('/api/home' + (skip ? '?skip=' + encodeURIComponent(skip) : ''));
  if (me !== visit) return;
  const now = new Date();
  const christmas = now.getMonth() === 11 && now.getDate() >= 24 && now.getDate() <= 26;
  const title = christmas ? `Joyeux Noël, ${d.name}` : `Bonjour ${d.name}`;
  const today = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  let souvenir;
  if (d.memory) {
    const year = new Date(d.memory.time).getFullYear();
    const caption = d.memory.kind === 'day' ? `Ce jour-là, en ${year}` : d.memory.kind === 'week' ? `Cette semaine-là, en ${year}` : 'Un souvenir';
    souvenir = el('div', { class: 'memory' },
      el('img', { src: photoUrl(d.memory.file), alt: caption }),
      el('footer', {}, el('div', {}, el('b', {}, caption), el('div', { class: 'small dim' }, longDate(d.memory.time))),
        button('Une autre', () => home(me, d.memory.file))));
  } else {
    souvenir = card(el('p', {}, d.indexing ? 'Je parcours tes photos pour trouver un souvenir…' : 'Aucune photo trouvée. Choisis ton dossier de photos dans les réglages.'));
  }

  const days = d.lastBackup ? Math.floor((Date.now() - d.lastBackup) / 86400000) : null;
  const tiles = el('div', { class: 'tiles' },
    card(el('div', { class: 'dim' }, 'Sauvegarde'),
      el('div', { class: 'big ' + (days === null || days > 7 ? 'bad' : 'good') }, days === null ? 'Jamais faite' : days === 0 ? 'Aujourd’hui' : `Il y a ${plural(days, 'jour')}`),
      button('Sauvegarder', () => go('backup'))),
    card(el('div', { class: 'dim' }, 'Place libre'),
      el('div', { class: 'big' }, d.disk ? size(d.disk.free) : '—'),
      button('Voir le détail', () => go('storage'))),
    card(el('div', { class: 'dim' }, 'Carte photo'),
      el('div', { class: 'big' }, d.cards.length ? 'Détectée' : 'Aucune'),
      button('Importer', () => go('import'), d.cards.length ? 'primary' : '')));

  render(title, today.charAt(0).toUpperCase() + today.slice(1), souvenir, tiles);
  if (d.indexing && !d.memory) setTimeout(() => { if (me === visit) guard(home)(me); }, 1200);
}

// ---------------------------------------------------------------- Mes photos : trois étapes
const STEPS = [['import', 'Choisir'], ['sort', 'Trier'], ['backup', 'Sauvegarder']];

// Les étapes ne sont que des repères : on avance avec les boutons en bas de la fenêtre.
function renderStep(name, title, lead, content = [], left = [], right = []) {
  const current = STEPS.findIndex(([id]) => id === (name === 'card' ? 'import' : name));
  render(title, lead, ...content);
  $('page').prepend(el('ol', { class: 'steps', 'aria-label': 'Où tu en es' }, STEPS.map(([, label], i) => el('li', {
    class: i < current ? 'done' : i === current ? 'now' : '', 'aria-current': i === current && 'step',
  }, el('span', { class: 'number' }, i < current ? '✓' : String(i + 1)), label))));
  $('page').append(el('footer', { class: 'commands' }, el('div', {}, left), el('div', {}, right)));
}

const shortPath = (p) => p.split('\\').filter(Boolean).slice(-2).join('\\');

// « D'où » vers « où » : ce que la copie va faire.
function flow(from, to) {
  const end = ([name, label, path, action]) => el('div', { class: 'end' }, icon(name), el('b', {}, label),
    el('span', { class: 'dim small', title: path || null }, path ? shortPath(path) : 'Pas encore choisi'), action || null);
  return el('div', { class: 'flow' }, end(from), el('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'), end(to));
}

const thumbs = (files) => el('div', { class: 'thumbs' }, files.map((f) => el('img', { src: photoUrl(f), alt: '', loading: 'lazy' })));

// ---------------------------------------------------------------- Étape 1 : choisir les photos
// Deux provenances : la carte SD (on copie d'abord) ou un dossier déjà là (on trie sur place).
async function importPage(me) {
  const d = await api('/api/cards');
  if (me !== visit) return;
  const choice = (name, title, hint, onclick) => el('button', { type: 'button', class: 'source', onclick: guard(onclick) },
    icon(name), el('b', {}, title), el('span', { class: 'dim' }, hint));
  renderStep('import', 'D’où viennent les photos ?', 'Choisis l’un ou l’autre.', [el('div', { class: 'sources' },
    choice('import', 'La carte SD', d.cards.length ? 'Carte détectée' : 'Insère ta carte', () => go('card')),
    choice('folder', 'Un dossier', 'Sur l’ordinateur, une clé USB ou un autre disque', chooseSortFolder))]);
}

async function pickSource(me) {
  const { folder } = await api('/api/pick', { setting: 'import' });
  if (folder && me === visit) go('card');
}

async function cardPage(me) {
  const d = await api('/api/cards');
  if (me !== visit) return;
  const back = button('Retour', () => go('import'));
  const manual = button('La carte n’apparaît pas…', () => pickSource(me));
  if (!d.cards.length) {
    renderStep('card', 'Insère ta carte SD', 'Tu n’as rien à sélectionner : L’atelier la détecte tout seul.',
      [flow(['import', 'Carte SD', 'En attente'], ['computer', 'Ton ordinateur', d.photosDir])], [back, manual]);
    const watch = setInterval(async () => {
      if (me !== visit) return clearInterval(watch);
      const now = await api('/api/cards').catch(() => null);
      if (now?.cards.length && me === visit) { clearInterval(watch); go('card'); }
    }, 3000);
    return;
  }
  const source = d.cards[d.cards.length - 1];
  const plan = await api('/api/import/plan', { card: source });
  if (me !== visit) return;
  const title = plan.count ? `${plan.photos} photos à copier depuis la carte` : 'Tout est déjà sur l’ordinateur';
  const names = plan.days.map((day) => el('input', { type: 'text', maxlength: 60, value: day.name, 'data-date': day.date, placeholder: 'Facultatif : Noël, Bretagne…', 'aria-label': 'Nom des photos du ' + longDate(day.date + 'T12:00') }));
  const naming = plan.days.length ? card(el('h2', {}, 'C’est quoi, ces photos ?'),
    plan.days.map((day, i) => el('label', { class: 'naming' }, el('span', {}, longDate(day.date + 'T12:00'), el('span', { class: 'small dim' }, ' · ' + plural(day.photos, 'photo'))), names[i]))) : null;
  renderStep('card', title, plan.count ? 'Toutes les nouvelles photos sont copiées et rangées par date. La carte n’est pas modifiée.' : 'Il n’y a rien de nouveau sur la carte.',
    [flow(['import', 'Carte SD', source], ['computer', 'Ton ordinateur', d.photosDir]), naming, thumbs(plan.samples),
      plan.photos > plan.samples.length ? el('p', { class: 'dim small' }, `et ${plan.photos - plan.samples.length} autres.`) : null],
    [back, manual],
    plan.count ? [button(`Copier sur l’ordinateur (${size(plan.bytes)})`, () => runImport(me, source, Object.fromEntries(names.map((n) => [n.dataset.date, n.value]))), 'primary')]
      : [button('Suivant : sauvegarder', () => go('backup'), 'primary')]);
}

async function runImport(me, source, names) {
  const p = progress();
  const { job } = await api('/api/import/run', { card: source, names });
  renderStep('card', 'Copie en cours', 'Ne retire pas la carte.', [p.node]);
  const result = await follow(job, p.update);
  startSorting(result.folders);
  if (me !== visit) return toast('Importation terminée.');
  renderStep('card', 'Les photos sont sur l’ordinateur', `${plural(result.count, 'fichier')} copiés et rangés par date.`,
    [el('div', { class: 'panel' }, result.folders.map((f) => el('div', { class: 'line' }, el('div', { title: f }, shortPath(f)))))],
    [], [button('Suivant : trier ces photos', () => go('sort'), 'primary')]);
}

// ---------------------------------------------------------------- Étape 2 : trier
const sharpCache = new Map();

// Netteté : variance du laplacien sur une version réduite de l'image.
function sharpness(img) {
  const w = 480;
  const h = Math.max(3, Math.round((w * img.naturalHeight) / img.naturalWidth));
  const canvas = el('canvas', { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  let sum = 0;
  let squares = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      sum += v;
      squares += v * v;
      n++;
    }
  }
  return squares / n - (sum / n) ** 2;
}

let sorting = null;

function startSorting(folders) {
  sorting = { folders, position: 0, done: [], kept: 0, out: 0, trash: new Set() };
}

async function chooseSortFolder() {
  const { folder } = await api('/api/pick', { setting: 'sort' });
  if (folder) { startSorting([folder]); go('sort'); }
}

async function sortPage(me) {
  if (!sorting) return go('import');
  const query = sorting.folders.map((f) => 'folder=' + encodeURIComponent(f)).join('&');
  const d = await api('/api/sort/groups?' + query);
  if (me !== visit) return;
  await loadFavorites();
  if (me !== visit) return;
  sorting.groups = d.groups;
  // Les photos déjà écartées ne sont plus listées : on reprend au premier groupe pas encore vu.
  const seen = new Set(sorting.done.flatMap((step) => step.mains));
  const next = d.groups.findIndex((g) => !g.every((shot) => seen.has(shot.main)));
  sorting.position = next < 0 ? d.groups.length : next;
  showGroup(me);
}

function showGroup(me) {
  const { groups, folders } = sorting;
  const undo = sorting.done.length ? button('Annuler le choix précédent', async () => {
    const last = sorting.done.pop();
    if (last.moved) await api('/api/sort/undo', { folders });
    sorting.kept -= last.kept;
    sorting.out -= last.moved;
    go('sort');
  }) : null;
  const other = button('Choisir d’autres photos', () => go('import'));

  if (sorting.position >= groups.length) {
    keys = null;
    const nothing = !groups.length && !sorting.done.length;
    return renderStep('sort', nothing ? 'Aucune photo dans ce dossier' : 'Tri terminé',
      nothing ? '' : `Photos gardées : ${sorting.kept}. Photos écartées : ${sorting.out}.`,
      [sorting.out ? el('div', { class: 'panel' },
        el('p', {}, 'Les photos écartées ne sont pas effacées. Elles sont rangées dans un dossier « À jeter » et prennent encore de la place. Pour les supprimer pour de bon, ouvre ce dossier et efface-les.'),
        el('div', { class: 'actions' }, [...sorting.trash].map((t) => button(`Voir les photos écartées (${shortPath(t.replace(/\\À jeter$/, ''))})`, () => api('/api/open', { path: t }))))) : null],
      [undo, other], [button('Suivant : sauvegarder', () => go('backup'), 'primary')]);
  }

  const group = groups[sorting.position];
  const kept = new Set();
  const scores = new Map();
  const confirm = button('', () => validate(kept));
  const refresh = () => {
    const out = group.length - kept.size;
    confirm.textContent = !kept.size ? (group.length > 1 ? `Écarter les ${group.length}` : 'Écarter') : out ? `Garder ${kept.size} et écarter ${out}` : 'Valider';
    confirm.classList.toggle('primary', kept.size > 0);
  };

  const files = group.map((shot) => shot.main);
  const single = group.length === 1;
  const badges = group.map(() => el('span', { class: 'small' }));
  const marks = group.map((_, i) => el('button', { type: 'button', class: 'keep', onclick: () => toggle(i) }, 'Garder'));
  const hearts = group.map((_, i) => el('button', { type: 'button', class: 'heart', title: 'Coup de cœur', onclick: guard(() => love(i)) }, icon('heart')));

  const view = (start) => {
    const viewer = openViewer({
      files,
      start,
      controls: (i) => [
        single ? null : button(kept.has(i) ? '☑ Gardée' : '☐ Garder', () => { toggle(i); viewer.refresh(); }, kept.has(i) ? 'kept' : ''),
        button(favorites.has(files[i]) ? '♥ Coup de cœur' : '♡ Coup de cœur', async () => { await love(i); viewer.refresh(); }),
      ].filter(Boolean),
      onKey: async (e, i) => {
        if (e.key === ' ' && !single) toggle(i);
        else if (e.key.toLowerCase() === 'c') await love(i);
        viewer.refresh();
      },
    });
  };

  const tiles = group.map((shot, i) => {
    const img = el('img', { src: photoUrl(shot.main), alt: `Photo ${i + 1}` });
    img.addEventListener('load', () => {
      if (!sharpCache.has(shot.main)) sharpCache.set(shot.main, sharpness(img));
      scores.set(i, sharpCache.get(shot.main));
      if (scores.size < group.length || group.length < 2) return;
      const best = Math.max(...scores.values());
      badges.forEach((badge, j) => {
        const ratio = scores.get(j) / best;
        badge.textContent = ratio === 1 ? 'La plus nette' : ratio < 0.4 ? 'Semble floue' : '';
        badge.className = 'small ' + (ratio === 1 ? 'good' : 'bad');
      });
    });
    return el('div', { class: 'shot' },
      el('button', { type: 'button', class: 'pic', onclick: () => (single ? view(i) : toggle(i)) }, img),
      el('div', { class: 'info' }, marks[i], hearts[i], button('Agrandir', () => view(i)), badges[i],
        el('span', { class: 'small dim' }, shot.main.split('\\').pop() + (shot.raw ? ' · RAW' : ''))));
  });

  function paint(i) {
    tiles[i].dataset.kept = String(kept.has(i));
    marks[i].textContent = kept.has(i) ? 'Gardée' : 'Garder';
    hearts[i].setAttribute('aria-pressed', String(favorites.has(files[i])));
  }

  // Ne plus garder une photo retire aussi son cœur.
  function toggle(i) {
    if (!tiles[i]) return;
    if (!kept.delete(i)) kept.add(i);
    else if (favorites.has(files[i])) guard(async () => { await setFavorite(files[i], false); paint(i); })();
    paint(i);
    refresh();
  }

  // Un coup de cœur est forcément une photo gardée.
  async function love(i) {
    const on = !favorites.has(files[i]);
    await setFavorite(files[i], on);
    if (on) kept.add(i);
    paint(i);
    refresh();
  }

  async function validate(choice) {
    if (!choice.size && group.length > 1 && !window.confirm(`Écarter les ${group.length} photos de ce groupe ?`)) return;
    const reject = group.filter((_, i) => !choice.has(i)).map((s) => s.main);
    confirm.disabled = true;
    if (reject.length) {
      const { trash } = await api('/api/sort/set-aside', { folders, reject });
      trash.forEach((t) => sorting.trash.add(t));
    }
    sorting.done.push({ mains: group.map((s) => s.main), kept: choice.size, moved: reject.length });
    sorting.kept += choice.size;
    sorting.out += reject.length;
    sorting.position++;
    if (me === visit) showGroup(me);
  }

  const answers = single
    ? [button('Écarter', () => validate(new Set())), button('Garder', () => validate(new Set([0])), 'primary')]
    : [button('Tout garder', () => validate(new Set(group.keys()))), confirm];
  if (single) marks[0].remove();
  // Les coups de cœur déjà donnés arrivent cochés.
  files.forEach((file, i) => { if (favorites.has(file)) kept.add(i); paint(i); });
  renderStep('sort', `Groupe ${sorting.position + 1} sur ${groups.length}`, single ? 'Une seule photo : tu la gardes ?' : 'Clique sur les photos que tu veux garder. « Agrandir » pour vérifier les détails.',
    [el('div', { class: 'shots' }, tiles)],
    [undo, other, button('Passer à la sauvegarde', () => go('backup'))],
    answers);
  refresh();
  keys = (e) => {
    if (e.key >= '1' && e.key <= '9') toggle(Number(e.key) - 1);
    if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && !confirm.disabled) guard(validate)(group.length === 1 ? new Set([0]) : kept);
  };
}

// ---------------------------------------------------------------- Étape 3 : sauvegarder
async function backupPage(me) {
  const back = button('Retour', () => go('sort'));
  renderStep('backup', 'Sauvegarder', 'Je regarde ce qu’il y a de nouveau…', [], [back]);
  const chosen = sorting?.folders[0] || '';
  const d = await api('/api/backup?folder=' + encodeURIComponent(chosen));
  if (me !== visit) return;
  if (d.running) {
    const p = progress();
    renderStep('backup', 'Sauvegarde en cours', 'Elle a démarré toute seule. Ne débranche pas le disque externe.', [p.node], [back]);
    await follow(d.running, (job) => { if (me === visit) p.update(job); });
    if (me === visit) go('backup');
    return;
  }
  const change = button(d.backupDir ? 'Changer…' : 'Choisir…', async () => { await api('/api/pick', { setting: 'backupDir' }); go('backup'); });
  const picture = flow(
    d.outside ? ['folder', 'Le dossier choisi', d.source] : ['computer', 'Tes photos', d.source],
    ['backup', 'Ton disque externe', d.backupDir, change]);
  const finish = (cls) => button('Terminer', () => go('home'), cls);
  let title = 'Tout est sauvegardé';
  let right = [finish('primary')];
  if (!d.backupDir) { title = 'Où veux-tu garder la copie ?'; right = [finish()]; }
  else if (!d.ready) { title = 'Branche ton disque externe'; right = [finish(), button('Vérifier à nouveau', () => go('backup'), 'primary')]; }
  else if (d.pending?.count) {
    title = `${plural(d.pending.count, 'fichier')} à sauvegarder`;
    right = [finish(), button(`Copier sur le disque externe (${size(d.pending.bytes)})`, async () => {
      const p = progress();
      const { job } = await api('/api/backup/run', { folder: chosen });
      renderStep('backup', 'Sauvegarde en cours', 'Ne débranche pas le disque externe.', [p.node]);
      const result = await follow(job, p.update);
      toast(`Sauvegarde terminée : ${plural(result.count, 'fichier')}.`);
      if (me === visit) go('backup');
    }, 'primary')];
  }
  renderStep('backup', title, 'Une deuxième copie de tes photos, au cas où l’ordinateur tombe en panne.',
    [picture, el('p', { class: 'dim small' }, d.lastBackup && !d.outside ? `Dernière sauvegarde : ${longDate(d.lastBackup)}.` : d.outside ? 'Seul ce dossier sera copié.' : 'Aucune sauvegarde faite pour l’instant.',
      d.outside ? ' Rien n’est effacé.' : ' Les réglages Lightroom et Photoshop sont copiés en même temps. Aucune photo n’est effacée.'),
      d.locked.length ? el('p', { class: 'bad' }, 'Lightroom est ouvert : ferme-le pour que son catalogue soit sauvegardé.') : null],
    [back], right);
}

// ---------------------------------------------------------------- Affichage en grand et diaporama
let closeViewer = null;

// Plein écran. Un clic zoome sur le détail visé ; le zoom reste au même endroit d'une photo à l'autre.
function openViewer({ files, start = 0, controls = () => [], onKey, onClose, slideshow = false }) {
  closeViewer?.();
  const previousKeys = keys;
  let index = start;
  let zoomed = false;
  let origin = '50% 50%';
  let timer = null;

  const img = el('img', { alt: '' });
  const stage = el('div', { class: 'stage' }, img);
  const count = el('span', { class: 'dim' });
  const extra = el('div', {});
  const box = el('div', { id: 'viewer', class: slideshow ? 'show' : '', role: 'dialog', 'aria-label': 'Photo en grand', tabindex: '-1' }, stage);

  const applyZoom = () => {
    const natural = img.naturalWidth / Math.max(1, Math.min(img.clientWidth, (img.clientHeight * img.naturalWidth) / Math.max(1, img.naturalHeight)));
    img.style.transformOrigin = origin;
    img.style.transform = zoomed ? `scale(${Math.max(2, natural)})` : 'none';
    stage.classList.toggle('zoomed', zoomed);
  };
  const aim = (e) => {
    const r = stage.getBoundingClientRect();
    origin = `${(100 * (e.clientX - r.left)) / r.width}% ${(100 * (e.clientY - r.top)) / r.height}%`;
  };
  img.addEventListener('load', applyZoom);
  if (!slideshow) {
    stage.addEventListener('click', (e) => { aim(e); zoomed = !zoomed; applyZoom(); });
    stage.addEventListener('mousemove', (e) => { if (zoomed) { aim(e); applyZoom(); } });
  }

  const refresh = () => {
    count.textContent = `${index + 1} sur ${files.length}`;
    extra.replaceChildren(...controls(index), ...(slideshow ? [] : [
      button('Retoucher dans Photoshop', () => retouch(files[index])),
      button('Voir le dossier', () => api('/api/open', { path: folderOf(files[index]) })),
    ]));
  };
  const show = (i) => {
    index = (i + files.length) % files.length;
    img.src = photoUrl(files[index]);
    refresh();
  };
  const play = () => { clearInterval(timer); timer = setInterval(() => show(index + 1), 5000); };
  const pause = button('Pause', () => {
    if (timer) { clearInterval(timer); timer = null; pause.textContent = 'Reprendre'; } else { play(); pause.textContent = 'Pause'; }
  });

  const close = () => {
    clearInterval(timer);
    box.remove();
    keys = previousKeys;
    closeViewer = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    onClose?.();
  };

  box.append(el('footer', { class: 'commands' },
    el('div', {}, button('Précédente', () => show(index - 1)), button('Suivante', () => show(index + 1)), slideshow ? pause : null, count),
    el('div', {}, extra, button('Fermer', close))));
  document.body.append(box);
  closeViewer = close;
  keys = (e) => {
    if (['Escape', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') show(index - 1);
    else if (e.key === 'ArrowRight') show(index + 1);
    else onKey?.(e, index);
  };
  show(index);
  box.focus();
  if (slideshow) {
    box.requestFullscreen?.().catch(() => {});
    play();
  }
  return { refresh };
}

// ---------------------------------------------------------------- Coups de cœur
let favorites = new Set();

async function loadFavorites() {
  favorites = new Set((await api('/api/favorites')).favorites);
}

async function setFavorite(file, on) {
  await api('/api/favorites', { file, on });
  if (on) favorites.add(file); else favorites.delete(file);
}

async function favoritesPage(me) {
  await loadFavorites();
  if (me !== visit) return;
  const files = [...favorites];
  if (!files.length) {
    return render('Mes coups de cœur', '', card(el('p', {}, 'Pendant le tri, clique sur le cœur d’une photo que tu adores. Elle arrivera ici.'),
      el('div', { class: 'actions' }, button('Trier des photos', () => go('import'), 'primary'))));
  }
  render('Mes coups de cœur', plural(files.length, 'photo'),
    el('div', { class: 'actions top-actions' }, button('Lancer le diaporama', () => openViewer({ files, slideshow: true }), 'primary')),
    el('div', { class: 'gallery' }, files.map((file, i) => el('figure', {},
      el('button', { type: 'button', class: 'pic', title: 'Voir en grand', onclick: () => openViewer({ files, start: i }) },
        el('img', { src: thumbUrl(file), alt: file.split('\\').pop(), loading: 'lazy' })),
      button('Retoucher', () => retouch(file)),
      button('Retirer', async () => { await setFavorite(file, false); go('favorites'); })))));
}

// ---------------------------------------------------------------- Le mot de bienvenue
function showGift(gift, preview = false) {
  const box = el('div', { id: 'gift', role: 'dialog', 'aria-label': 'Un mot pour toi' }, el('div', {},
    gift.photo ? el('img', { src: '/gift-photo?v=' + Date.now(), alt: '' }) : null,
    el('p', {}, gift.message),
    gift.de ? el('p', { class: 'signature' }, gift.de) : null,
    button(preview ? 'Fermer l’aperçu' : 'Découvrir L’atelier', async () => {
      if (!preview) await api('/api/gift/seen', {});
      box.remove();
    }, 'primary')));
  document.body.append(box);
}

// Écran pour écrire le mot, directement dans l'application.
function giftEditor(draft) {
  const message = el('textarea', { rows: 5, maxlength: 2000, 'aria-label': 'Message', placeholder: 'Joyeux Noël…' });
  message.value = draft.message;
  const from = el('input', { type: 'text', value: draft.de, maxlength: 80, 'aria-label': 'Signature', placeholder: 'Signature' });
  const photoState = el('span', { class: 'dim' });
  let hasPhoto = draft.photo;
  const remove = button('Retirer la photo', () => setPhoto({ remove: true }));
  const refresh = () => { photoState.textContent = hasPhoto ? 'Photo ajoutée.' : 'Pas de photo.'; remove.hidden = !hasPhoto; };
  async function setPhoto(body) {
    hasPhoto = (await api('/api/gift/photo', body)).photo;
    refresh();
  }
  const save = () => api('/api/gift', { message: message.value, de: from.value });
  refresh();
  return card(
    el('p', { class: 'dim' }, 'Il s’affiche une fois, au prochain lancement. Il reste uniquement sur ce PC.'),
    message,
    el('div', { class: 'actions' }, from),
    el('div', { class: 'actions' }, button('Choisir une photo…', () => setPhoto({})), remove, photoState),
    el('div', { class: 'actions' },
      button('Enregistrer', async () => { await save(); toast('Mot enregistré.'); }, 'primary'),
      button('Aperçu', () => showGift({ message: message.value, de: from.value, photo: hasPhoto }, true))));
}

// ---------------------------------------------------------------- Stockage
const COLORS = ['#f0b45a', '#d9775c', '#7fb3a8', '#a99bd1', '#9dbb72', '#d891ab', '#7ea6d4', '#c7a77d', '#8f8a82'];
let exploring = null;

// Découpe un rectangle en blocs proportionnels à la taille, aussi carrés que possible.
function layout(items, x, y, w, h, out = []) {
  if (items.length === 1) { out.push({ ...items[0], x, y, w, h }); return out; }
  const total = items.reduce((a, b) => a + b.size, 0);
  let cut = 1;
  let sum = items[0].size;
  while (cut < items.length - 1 && sum + items[cut].size / 2 < total / 2) sum += items[cut++].size;
  const share = sum / total;
  if (w >= h) {
    layout(items.slice(0, cut), x, y, w * share, h, out);
    layout(items.slice(cut), x + w * share, y, w * (1 - share), h, out);
  } else {
    layout(items.slice(0, cut), x, y, w, h * share, out);
    layout(items.slice(cut), x, y + h * share, w, h * (1 - share), out);
  }
  return out;
}

function donut(disk, selected) {
  const used = Math.round((100 * (disk.total - disk.free)) / disk.total);
  return el('button', { type: 'button', class: 'disk', 'aria-pressed': String(selected), onclick: () => { exploring = disk.root; go('storage'); } },
    el('span', { class: 'donut', style: `background:conic-gradient(${used > 90 ? 'var(--red)' : 'var(--amber)'} ${used}%, var(--line) 0)` }, el('span', {}, used + ' %')),
    el('span', {}, el('b', {}, 'Disque ' + disk.root.slice(0, 2)), el('span', { class: 'small' }, size(disk.free) + ' libres'), el('span', { class: 'small dim' }, 'sur ' + size(disk.total))));
}

function crumbs(path) {
  const parts = path.split('\\').filter(Boolean);
  // Un chemin trop long garde le disque et les trois derniers dossiers.
  return el('nav', { class: 'crumbs', 'aria-label': 'Emplacement' }, parts.map((part, i) => {
    if (i > 0 && i < parts.length - 3) return i === 1 ? el('span', { class: 'dim' }, '… ›') : null;
    const target = parts.slice(0, i + 1).join('\\') + (i === 0 ? '\\' : '');
    return el('button', { type: 'button', onclick: () => { exploring = target; go('storage'); } }, part);
  }));
}

async function storagePage(me, refresh) {
  const d = await api('/api/drives');
  if (me !== visit) return;
  const current = exploring || d.home;
  const area = card(el('p', { class: 'dim' }, 'Je mesure les dossiers… Un disque entier peut prendre quelques minutes.'));
  render('Espace de stockage', 'Plus un bloc est grand, plus il prend de place. Clique dessus pour voir dedans.',
    el('div', { class: 'disks' }, d.drives.map((x) => donut(x, current.startsWith(x.root)))), area);

  const { job } = await api('/api/explore', { path: current, refresh: Boolean(refresh) });
  const result = await follow(job, (j) => { if (me === visit) area.firstChild.textContent = `Je mesure les dossiers… ${plural(j.done, 'fichier')} vus.`; });
  if (me !== visit) return;

  const shown = result.items.slice(0, 8).filter((item) => item.size > result.total * 0.012);
  const rest = result.total - shown.reduce((a, b) => a + b.size, 0);
  if (rest > 0) shown.push({ name: 'Tout le reste', size: rest, rest: true });
  shown.forEach((item, i) => { item.color = item.rest ? COLORS[COLORS.length - 1] : COLORS[i]; });
  const enter = (item) => (item.dir ? () => { exploring = item.path; go('storage'); } : null);
  const tag = (item) => (item.dir ? 'button' : 'div');

  const map = el('div', { class: 'treemap' }, shown.length ? layout(shown, 0, 0, 1000, 440).map((b) => el(tag(b), {
    class: 'block', title: `${b.name} — ${size(b.size)}`, onclick: enter(b) || (() => {}),
    style: `left:${b.x / 10}%;top:${b.y / 4.4}%;width:${b.w / 10}%;height:${b.h / 4.4}%;background:${b.color}`,
  }, b.w > 90 && b.h > 55 ? [el('b', {}, b.name), el('span', {}, size(b.size))] : null)) : el('p', { class: 'dim' }, 'Ce dossier est vide.'));

  area.replaceChildren(
    crumbs(current),
    el('p', {}, el('span', { class: 'big' }, size(result.total)), el('span', { class: 'dim' }, ' dans ce dossier')),
    map,
    el('div', {}, shown.map((item) => el(tag(item), { class: 'entry', onclick: enter(item) || (() => {}) },
      el('span', { class: 'dot', style: `background:${item.color}` }), el('span', { class: 'name' }, item.name),
      el('span', { class: 'size' }, size(item.size)), el('span', { class: 'size dim' }, Math.round((100 * item.size) / (result.total || 1)) + ' %')))),
    el('div', { class: 'actions' },
      button('Ouvrir ce dossier dans Windows', () => api('/api/open', { path: current })),
      button('Mesurer à nouveau', () => storagePage(++visit, true))));
}

// ---------------------------------------------------------------- Réglages
async function settingsPage(me) {
  const d = await api('/api/config');
  if (me !== visit) return;
  const toggle = (key, label, hint) => el('label', { class: 'toggle' },
    el('input', { type: 'checkbox', checked: d[key] && 'checked', onchange: guard((e) => api('/api/settings', { [key]: e.target.checked })) }),
    el('span', {}, label, el('span', { class: 'small dim' }, hint)));
  const pick = (setting) => async () => { await api('/api/pick', { setting }); sorting = null; go('settings'); };
  render('Réglages', (d.demo ? 'Mode démonstration. ' : '') + `Version ${d.version}`,
    card(el('h2', {}, 'Dossier des photos'), el('div', { class: 'line' }, el('div', {}, d.photosDir), button('Changer', pick('photosDir')))),
    card(el('h2', {}, 'Autres dossiers de photos'),
      el('p', { class: 'dim small' }, 'Par exemple de vieilles photos sur un autre disque : la recherche, le calendrier et les doublons les incluront.'),
      d.extraDirs.map((dir) => el('div', { class: 'line' }, el('div', {}, dir), button('Retirer', async () => { await api('/api/settings', { removeDir: dir }); go('settings'); }))),
      el('div', { class: 'actions' }, button('Ajouter un dossier…', pick('extraDir')))),
    card(el('h2', {}, 'Sauvegarde'),
      el('div', { class: 'line' }, el('div', {}, d.backupDir || 'Pas encore de disque choisi'), button(d.backupDir ? 'Changer' : 'Choisir', pick('backupDir'))),
      toggle('autoBackup', 'Sauvegarder tout seul quand le disque est branché', 'Sinon, L’atelier le propose.'),
      d.app ? toggle('background', 'Rester actif près de l’horloge', 'L’atelier démarre avec Windows et sauvegarde même quand sa fenêtre est fermée.') : null));
}

// Page cachée, absente du menu : Ctrl+Maj+M.
async function giftPage(me) {
  const { draft } = await api('/api/gift');
  if (me !== visit) return;
  render('Le mot de bienvenue', 'Écran caché : il n’apparaît dans aucun menu.', giftEditor(draft),
    el('div', { class: 'actions' }, button('Fermer', () => go('home'))));
}

// ---------------------------------------------------------------- Menu
const PAGES = { home, favorites: favoritesPage, import: importPage, card: cardPage, sort: sortPage, backup: backupPage, storage: storagePage, settings: settingsPage, gift: giftPage, search: searchPage, calendar: calendarPage, duplicates: duplicatesPage, adobe: adobePage };
const MENU = [['photos', 'Mes photos', 'import'], ['search', 'Rechercher', 'search'], ['calendar', 'Calendrier', 'calendar'], ['favorites', 'Mes coups de cœur', 'favorites'],
  ['duplicates', 'Doublons', 'duplicates'], ['adobe', 'Lightroom, Photoshop', 'adobe'], ['storage', 'Espace de stockage', 'storage'], ['settings', 'Réglages', 'settings']];

function go(name) {
  closeViewer?.();
  visit++;
  keys = null;
  const entry = name === 'card' || STEPS.some(([id]) => id === name) ? 'photos' : name;
  for (const b of $('menu').querySelectorAll('[data-page]')) b.toggleAttribute('aria-current', b.dataset.page === entry);
  $('page').scrollTop = 0;
  guard(PAGES[name])(visit);
}

$('burger').append(icon('burger'));
$('burger').addEventListener('click', () => document.body.classList.toggle('mini'));
$('brand').append(icon('home'), el('span', {}, 'L’atelier'));
$('brand').addEventListener('click', () => go('home'));
for (const [id, label, target] of MENU) {
  $('menu').append(el('button', { type: 'button', 'data-page': id, title: label, class: id === 'settings' ? 'bottom' : '', onclick: () => { if (id === 'calendar') calendarDay = ''; go(target); } }, icon(id), el('span', {}, label)));
}
// Ce qui se passe en arrière-plan, juste au-dessus des Réglages.
const activity = el('button', { type: 'button', id: 'activity', hidden: 'hidden', onclick: () => go('backup') });
$('menu').querySelector('.bottom').before(activity);
let reported = 0;
async function watchStatus() {
  const s = await api('/api/status').catch(() => null);
  if (!s) return;
  const running = s.auto?.running;
  activity.hidden = !running && !s.proposal;
  activity.textContent = running ? `Sauvegarde… ${s.auto.total ? `${s.auto.done} sur ${s.auto.total}` : ''}` : s.proposal ? 'Disque branché : sauvegarder' : '';
  if (s.auto && !running && s.auto.at > reported) {
    reported = s.auto.at;
    if (s.auto.error) toast('Sauvegarde automatique interrompue : ' + s.auto.error);
    else if (s.auto.count) toast(`Sauvegarde automatique terminée : ${plural(s.auto.count, 'fichier')}.${s.auto.locked.length ? ' Ferme Lightroom pour copier son catalogue.' : ''}`);
  }
}
setInterval(watchStatus, 3000);
if (innerWidth < 760) document.body.classList.add('mini');
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); return go('gift'); }
  keys?.(e);
});
go('home');
guard(async () => {
  const { gift, seen } = await api('/api/gift');
  if (gift && !seen) showGift(gift);
})();
