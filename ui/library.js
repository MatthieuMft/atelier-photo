// Recherche, calendrier, doublons, Lightroom et Photoshop.

const thumbUrl = (file) => photoUrl(file) + '&small=1';
const fileName = (file) => file.split('\\').pop();
const folderOf = (file) => file.slice(0, file.lastIndexOf('\\'));

const retouch = async (file) => {
  const { opened, demo } = await api('/api/retouch', { file });
  toast(demo ? `Démonstration : Photoshop ouvrirait ${opened}.` : `J’ouvre ${opened} dans Photoshop…`);
};

// Grille de photos : un clic agrandit, un bouton envoie dans Photoshop.
function gallery(files) {
  return el('div', { class: 'gallery' }, files.map((file, i) => el('figure', {},
    el('button', { type: 'button', class: 'pic', title: 'Voir en grand', onclick: () => openViewer({ files, start: i }) },
      el('img', { src: thumbUrl(file), alt: fileName(file), loading: 'lazy' })),
    el('figcaption', { class: 'small dim', title: file }, fileName(folderOf(file)) + ' · ' + fileName(file)),
    button('Retoucher', () => retouch(file)))));
}

// Seulement la toute première fois : ensuite l'index se met à jour sans déranger.
const indexingNote = (d, first) => (first ? el('p', { class: 'dim' },
  `Je parcours tes photos pour la première fois… ${d.progress.total ? `${d.progress.done} sur ${d.progress.total}` : ''}`) : null);

// ---------------------------------------------------------------- Rechercher
const query = { q: '', year: '', date: '', lens: '', camera: '', limit: 120 };

async function searchPage(me) {
  const results = el('div', {});
  const select = (key, label) => el('select', { 'aria-label': label, onchange: (e) => { query[key] = e.target.value; update(); } });
  const fields = { year: select('year', 'Année'), lens: select('lens', 'Objectif'), camera: select('camera', 'Appareil') };
  const names = { year: 'Toutes les années', lens: 'Tous les objectifs', camera: 'Tous les appareils' };
  let typing = null;
  const text = el('input', { type: 'search', value: query.q, placeholder: 'Nom, dossier, mois… (ex. noël 2024)', 'aria-label': 'Mots à chercher', oninput: (e) => {
    query.q = e.target.value;
    clearTimeout(typing);
    typing = setTimeout(() => update(), 250);
  } });
  const date = el('input', { type: 'date', value: query.date, 'aria-label': 'Jour précis', onchange: (e) => { query.date = e.target.value; update(); } });

  let latest = 0;
  const update = guard(async (keepLimit) => {
    if (!keepLimit) query.limit = 120;
    const mine = ++latest;
    const d = await api('/api/search?' + new URLSearchParams(query));
    if (me !== visit || mine !== latest) return;
    for (const [key, list] of [['year', d.facets.years], ['lens', d.facets.lenses], ['camera', d.facets.cameras]]) {
      // On ne reconstruit pas une liste que l'on est en train de dérouler.
      if (document.activeElement === fields[key] && fields[key].options.length) continue;
      fields[key].replaceChildren(el('option', { value: '' }, names[key]), ...list.map((x) => el('option', { value: x.value }, `${x.value} (${x.total})`)));
      fields[key].value = query[key];
      fields[key].hidden = !list.length;
    }
    const first = d.indexing && !d.facets.years.length;
    results.replaceChildren(...[
      indexingNote(d, first),
      el('p', { class: 'dim' }, d.count ? plural(d.count, 'photo') : first ? '' : 'Aucune photo ne correspond.'),
      gallery(d.items.map((x) => x.file)),
      d.count > d.items.length ? el('div', { class: 'actions' }, button('Voir plus de photos', () => { query.limit += 240; update(true); })) : null,
    ].filter(Boolean));
    if (first) setTimeout(() => { if (me === visit && mine === latest) update(true); }, 1500);
  });

  const clear = button('Effacer', () => { Object.assign(query, { q: '', year: '', date: '', lens: '', camera: '' }); go('search'); });
  render('Rechercher', 'Retrouve une photo par son nom, sa date, son année ou son objectif.',
    el('div', { class: 'filters' }, text, fields.year, date, fields.lens, fields.camera, clear), results);
  text.focus();
  await update();
}

// ---------------------------------------------------------------- Calendrier
let calendarYear = '';
let calendarDay = '';

async function calendarPage(me) {
  if (calendarDay) return dayPage(me);
  const d = await api('/api/calendar?year=' + calendarYear);
  if (me !== visit) return;
  calendarYear = d.year;
  const tabs = el('div', { class: 'years' }, d.years.map((y) => el('button', {
    type: 'button', 'aria-pressed': String(y.value === d.year), onclick: () => { calendarYear = y.value; go('calendar'); },
  }, y.value, el('span', { class: 'small dim' }, ' ' + y.total))));

  const month = (index) => {
    const first = new Date(Number(d.year), index, 1);
    const days = new Date(Number(d.year), index + 1, 0).getDate();
    const prefix = `${d.year}-${String(index + 1).padStart(2, '0')}`;
    const cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => el('span', { class: 'weekday' }, x));
    for (let i = 0; i < (first.getDay() + 6) % 7; i++) cells.push(el('span', {}));
    let total = 0;
    for (let n = 1; n <= days; n++) {
      const key = `${prefix}-${String(n).padStart(2, '0')}`;
      const count = d.days[key] || 0;
      total += count;
      cells.push(count ? el('button', { type: 'button', title: `${n} : ${plural(count, 'photo')}`, onclick: () => { calendarDay = key; go('calendar'); } }, String(n))
        : el('span', { class: 'dim' }, String(n)));
    }
    return total ? el('section', { class: 'month' },
      el('h2', {}, first.toLocaleDateString('fr-FR', { month: 'long' }), el('span', { class: 'small dim' }, ` · ${plural(total, 'photo')}`)),
      el('div', { class: 'grid' }, cells)) : null;
  };

  render('Calendrier', 'Les jours en couleur contiennent des photos. Clique dessus.',
    d.years.length ? tabs : card(indexingNote(d, d.indexing) || el('p', {}, 'Aucune photo trouvée.')),
    d.years.length ? el('div', { class: 'months' }, Array.from({ length: 12 }, (_, i) => month(i)).filter(Boolean)) : null);
  if (d.indexing && !d.years.length) setTimeout(() => { if (me === visit) go('calendar'); }, 1500);
}

async function dayPage(me) {
  const d = await api('/api/search?' + new URLSearchParams({ date: calendarDay, limit: 1000 }));
  if (me !== visit) return;
  const files = d.items.map((x) => x.file).reverse();
  const folders = [...new Set(files.map(folderOf))];
  render(longDate(calendarDay + 'T12:00'), plural(d.count, 'photo'),
    el('div', { class: 'actions top-actions' },
      button('← Retour au calendrier', () => { calendarDay = ''; go('calendar'); }),
      files.length ? button('Diaporama', () => openViewer({ files, slideshow: true })) : null,
      folders.length === 1 ? button('Trier ce dossier', () => { startSorting(folders); go('sort'); }) : null),
    gallery(files));
}

// ---------------------------------------------------------------- Doublons
async function duplicatesPage(me) {
  const config = await api('/api/config');
  if (me !== visit) return;
  const places = [config.photosDir, ...config.extraDirs];
  const results = el('div', {});
  const start = button('Chercher les doublons', () => scan(), 'primary');
  render('Doublons', 'Les photos enregistrées en plusieurs exemplaires, strictement identiques.',
    card(el('h2', {}, 'Je cherche dans'), places.map((p) => el('div', { class: 'line' }, el('div', {}, p))),
      el('p', { class: 'dim small' }, 'La sauvegarde n’est jamais comptée.'),
      el('div', { class: 'actions' }, start, button('Ajouter un dossier…', async () => { await api('/api/pick', { setting: 'extraDir' }); go('duplicates'); }))),
    results);

  async function scan() {
    start.disabled = true;
    const waiting = el('p', { class: 'dim' }, 'Je compare tes photos…');
    results.replaceChildren(waiting);
    const { job } = await api('/api/duplicates/search', {});
    const d = await follow(job, (j) => { waiting.textContent = j.total ? `Je compare tes photos… ${j.done} sur ${j.total}` : 'Je compare tes photos…'; });
    start.disabled = false;
    if (me === visit) show(d);
  }

  function show(d) {
    if (!d.total) return results.replaceChildren(card(el('p', {}, 'Aucun doublon. Rien à faire.')));
    const keeps = new Map(d.groups.map((g) => [g.id, g.files[0].file]));
    const apply = async (ids) => {
      const done = await api('/api/duplicates/set-aside', { choices: ids.map((id) => ({ id, keep: keeps.get(id) })) });
      if (me !== visit) return;
      results.replaceChildren(card(
        el('p', {}, `${plural(done.count, 'fichier')} mis de côté dans « À jeter ». Rien n’est effacé.`),
        el('div', { class: 'actions' },
          button('Annuler', async () => { await api('/api/duplicates/undo', {}); await scan(); }),
          done.trash.map((t) => button('Voir « À jeter »', () => api('/api/open', { path: t }))),
          button('Chercher à nouveau', () => scan(), 'primary'))));
    };
    const group = (g) => {
      const box = el('section', { class: 'panel double' });
      const paint = () => box.replaceChildren(
        el('img', { src: thumbUrl(g.files[0].file), alt: '', loading: 'lazy' }),
        el('div', {},
          el('b', {}, `${g.files.length} exemplaires de ${size(g.size)}`),
          g.files.map(({ file }) => el('label', { class: 'copy' },
            el('input', { type: 'radio', name: g.id, checked: keeps.get(g.id) === file && 'checked', onchange: () => { keeps.set(g.id, file); paint(); } }),
            el('span', {}, file), el('span', { class: keeps.get(g.id) === file ? 'small good' : 'small dim' }, keeps.get(g.id) === file ? 'gardé' : 'mis de côté'))),
          el('div', { class: 'actions' }, button('Mettre les autres de côté', () => apply([g.id])))));
      paint();
      return box;
    };
    results.replaceChildren(...[
      card(el('p', {}, `${plural(d.files, 'copie')} en trop, soit ${size(d.bytes)}.`),
        el('p', { class: 'dim small' }, 'Le point indique l’exemplaire gardé ; clique pour en choisir un autre. Si Lightroom connaît une copie mise de côté, il la signalera comme introuvable.'),
        el('div', { class: 'actions' }, button(d.total > d.groups.length ? `Traiter les ${d.groups.length} groupes affichés` : 'Mettre toutes les copies de côté', () => {
          if (window.confirm(`Mettre de côté les copies de ${plural(d.groups.length, 'groupe')} ?`)) return apply(d.groups.map((g) => g.id));
        }, 'primary'))),
      ...d.groups.map(group),
    ]);
  }
}

// ---------------------------------------------------------------- Lightroom et Photoshop
async function adobePage(me) {
  const [d, config] = await Promise.all([api('/api/adobe'), api('/api/config')]);
  if (me !== visit) return;
  const line = (title, detail) => el('div', { class: 'line' }, el('div', {}, el('b', {}, title), el('div', { class: 'small dim' }, detail)));
  const labels = { Lightroom: 'Préréglages et préférences Lightroom', CameraRaw: 'Préréglages et profils Camera Raw' };
  const found = [
    ...d.folders.map((f) => line(labels[f.name] || `Réglages ${f.name.replace('Adobe ', '')} (pinceaux, actions…)`, f.dir)),
    ...d.catalogs.map((c) => line(`Catalogue ${fileName(c.file)}${c.open ? ' — Lightroom est ouvert' : ''}`, c.file)),
  ];
  const where = !d.backupDir ? 'Choisis d’abord un disque de sauvegarde.' : d.ready ? `Copiés dans ${d.target}.` : 'Branche ton disque de sauvegarde.';
  render('Lightroom et Photoshop', 'Tes réglages sont copiés avec tes photos à chaque sauvegarde.',
    card(el('h2', {}, 'Ce qui sera sauvegardé'),
      found.length ? found : el('p', {}, 'Je n’ai trouvé ni Lightroom ni Photoshop sur cet ordinateur.'),
      el('p', { class: 'dim small' }, where + ' Le catalogue n’est copié que lorsque Lightroom est fermé ; je garde la dernière copie et la précédente.'),
      el('div', { class: 'actions' }, button('Aller à la sauvegarde', () => { sorting = null; go('backup'); }, 'primary'))),
    card(el('h2', {}, 'Bouton « Retoucher »'),
      el('div', { class: 'line' }, el('div', {}, config.photoshopFound || 'Photoshop introuvable.'),
        button('Choisir Photoshop…', async () => { await api('/api/pick', { setting: 'photoshop' }); go('adobe'); }))));
}
