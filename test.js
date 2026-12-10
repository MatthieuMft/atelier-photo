// Tests des actions sur les fichiers : node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const photos = require('./lib/photos');
const actions = require('./lib/actions');
const library = require('./lib/library');
const duplicates = require('./lib/duplicates');
const adobe = require('./lib/adobe');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-'));
const write = (file, content, when) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  if (when) fs.utimesSync(file, when, when);
};
const job = () => ({ done: 0 });
const march = new Date(2024, 2, 5, 12, 0, 0);

test('regroupe selon l’écart entre les prises', () => {
  const shots = [0, 1000, 3000, 60000, 61000].map((time) => ({ time }));
  assert.deepStrictEqual(photos.groupShots(shots, 4).map((g) => g.length), [3, 2]);
});

test('importe par date, garde la carte intacte et ne recopie pas', async () => {
  const [card, library] = [temp(), temp()];
  write(path.join(card, 'A.jpg'), 'jpeg', march);
  write(path.join(card, 'A.nef'), 'raw!!', march);
  const plan = await actions.planImport(card, library);
  assert.strictEqual(plan.copies.length, 2);
  await actions.runCopies(plan.copies, job());
  assert.ok(fs.existsSync(path.join(library, '2024', '2024-03-05', 'A.nef')));
  assert.ok(fs.existsSync(path.join(card, 'A.jpg')));
  assert.strictEqual((await actions.planImport(card, library)).copies.length, 0);
});

test('le tri déplace RAW, JPEG et XMP ensemble, puis s’annule', async () => {
  const folder = temp();
  for (const name of ['A.jpg', 'A.nef', 'A.xmp', 'B.jpg']) write(path.join(folder, name), name, march);
  const shots = await photos.listShots(folder);
  assert.strictEqual(shots.length, 2);
  const moves = await actions.setAside(folder, shots.find((s) => s.main.endsWith('A.jpg')).files);
  assert.deepStrictEqual(fs.readdirSync(path.join(folder, photos.TRASH)).sort(), ['A.jpg', 'A.nef', 'A.xmp']);
  assert.strictEqual((await photos.listShots(folder)).length, 1);
  await actions.undo(moves);
  assert.ok(fs.existsSync(path.join(folder, 'A.nef')));
});

test('la sauvegarde met de côté l’ancienne version et n’efface rien', async () => {
  const [source, target] = [temp(), temp()];
  write(path.join(source, 'A.jpg'), 'v1', march);
  await actions.runCopies((await actions.planBackup(source, target)).copies, job());
  assert.strictEqual((await actions.planBackup(source, target)).copies.length, 0);
  write(path.join(source, 'A.jpg'), 'version 2', new Date(2024, 3, 1));
  await actions.runCopies((await actions.planBackup(source, target)).copies, job());
  assert.strictEqual(fs.readFileSync(path.join(target, 'A.jpg'), 'utf8'), 'version 2');
  assert.strictEqual(fs.readFileSync(path.join(target, photos.OLD, 'A.jpg'), 'utf8'), 'v1');
  fs.rmSync(path.join(source, 'A.jpg'));
  await actions.planBackup(source, target);
  assert.ok(fs.existsSync(path.join(target, 'A.jpg')));
});

test('refuse une sauvegarde dans le dossier des photos', async () => {
  const source = temp();
  await assert.rejects(actions.planBackup(source, path.join(source, 'copie')));
});

test('retrouve l’aperçu JPEG et la date dans un fichier RAW', () => {
  const jpeg = Buffer.from('ffd8ffe000040000ffda000200112233ffd9', 'hex');
  const raw = Buffer.concat([Buffer.from('II*\0 2019:12:24 18:30:00\0', 'latin1'), jpeg, Buffer.alloc(32)]);
  assert.deepStrictEqual(photos.extractPreview(raw), jpeg);
});

test('importe sous le nom donné, sans recopier ni écraser deux fichiers de même nom', async () => {
  const [card, photosDir] = [temp(), temp()];
  write(path.join(card, '100', 'A.jpg'), 'une', march);
  write(path.join(card, '101', 'A.jpg'), 'autre photo', march);
  const plan = await actions.planImport(card, photosDir, { '2024-03-05': ' Noël: chez Mamie. ' });
  await actions.runCopies(plan.copies, job());
  const folder = path.join(photosDir, '2024', '2024-03-05 Noël chez Mamie');
  assert.deepStrictEqual(fs.readdirSync(folder).sort(), ['A (2).jpg', 'A.jpg']);
  assert.strictEqual((await actions.planImport(card, photosDir)).copies.length, 0);
  assert.strictEqual((await actions.planImport(card, photosDir, { '2024-03-05': 'Autre nom' })).copies.length, 0);
});

test('lit l’appareil et l’objectif, puis les retrouve à la recherche', async () => {
  const exif = (entries) => {
    const head = Buffer.alloc(10 + entries.length * 12 + 4);
    head.write('II', 0);
    head.writeUInt16LE(42, 2);
    head.writeUInt32LE(8, 4);
    head.writeUInt16LE(entries.length, 8);
    let offset = head.length;
    const values = entries.map(([tag, text], i) => {
      const bytes = Buffer.from(text + '\0', 'latin1');
      [[tag, 10, 2], [2, 12, 2], [bytes.length, 14, 4], [offset, 18, 4]].forEach(([v, at, n]) => head.writeUIntLE(v, at + i * 12, n));
      offset += bytes.length;
      return bytes;
    });
    return Buffer.concat([head, ...values]);
  };
  const root = temp();
  write(path.join(root, '2019 Bretagne', 'A.nef'), exif([[0x0110, 'NIKON D750'], [0x0132, '2019:08:02 10:00:00'], [0xa434, '24-70mm f/2.8']]));
  write(path.join(root, '2019 Bretagne', 'A.jpg'), exif([[0x0132, '2019:08:02 10:00:00']]));
  const shots = library.toShots(await library.buildIndex([root], [], {}), [root]);
  assert.strictEqual(shots.length, 1);
  assert.strictEqual(library.search(shots, { q: 'bretagne aout', lens: '24-70mm f/2.8', year: '2019' }).count, 1);
  assert.strictEqual(library.search(shots, { q: 'noel' }).count, 0);
  assert.deepStrictEqual(library.calendar(shots, '').days, { '2019-08-02': 1 });
});

test('repère les doublons, ignore la sauvegarde et met les copies de côté', async () => {
  const root = temp();
  const backup = path.join(root, 'sauvegarde');
  write(path.join(root, 'A.jpg'), 'identique');
  write(path.join(root, 'autre', 'A - Copie.jpg'), 'identique');
  write(path.join(root, 'autre', 'A - Copie.xmp'), 'reglages');
  write(path.join(root, 'B.jpg'), 'different');
  write(path.join(backup, 'A.jpg'), 'identique');
  const groups = await duplicates.find([root], [backup]);
  assert.strictEqual(groups.length, 1);
  assert.strictEqual(groups[0].files[0].file, path.join(root, 'A.jpg'));
  const moves = await duplicates.setAside(groups[0], groups[0].files[0].file);
  assert.strictEqual(moves.length, 2);
  assert.ok(fs.existsSync(path.join(root, 'A.jpg')));
  assert.ok(fs.existsSync(path.join(root, photos.TRASH, 'autre', 'A - Copie.jpg')));
  await assert.rejects(duplicates.setAside(groups[0], path.join(root, 'B.jpg')));
});

test('copie les réglages Adobe, attend que Lightroom soit fermé, garde une seule version précédente', async () => {
  const [appData, photosDir, backup, elsewhere] = [temp(), temp(), temp(), temp()];
  const catalog = path.join(elsewhere, 'Cat.lrcat');
  write(path.join(appData, 'Adobe', 'Lightroom', 'Develop Presets', 'p.xmp'), 'p', march);
  write(path.join(appData, 'Adobe', 'CameraRaw', 'Cache', 'x.dat'), 'cache', march);
  write(catalog, 'v1', march);
  write(path.join(appData, 'Adobe', 'Lightroom', 'Preferences', 'Lightroom Preferences.agprefs'), `x = "${catalog.replace(/\\/g, '\\\\')}",`, march);
  write(catalog + '.lock', 'ouvert');
  let plan = await adobe.plan(appData, photosDir, backup);
  assert.deepStrictEqual(plan.locked, ['Cat.lrcat']);
  assert.ok(!plan.copies.some((c) => c.from.endsWith('.dat') || c.from.endsWith('.lrcat')));
  fs.rmSync(catalog + '.lock');
  for (const [content, when] of [['v1', march], ['version2', new Date(2024, 3, 1)], ['la version 3', new Date(2024, 4, 1)]]) {
    write(catalog, content, when);
    plan = await adobe.plan(appData, photosDir, backup);
    await actions.runCopies(plan.copies, job());
  }
  const folder = path.join(backup, adobe.FOLDER, 'Catalogues', `${path.basename(elsewhere)} - Cat`);
  assert.strictEqual(fs.readFileSync(path.join(folder, 'Cat.lrcat'), 'utf8'), 'la version 3');
  assert.deepStrictEqual(fs.readdirSync(path.join(folder, 'précédente')), ['Cat.lrcat']);
});
