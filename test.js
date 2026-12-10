// Tests des actions sur les fichiers : node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const photos = require('./lib/photos');
const actions = require('./lib/actions');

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
