// (Re)crée le bac à sable de démonstration : fausses photos, fausse carte SD, faux disque externe.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const data = path.join(__dirname, '..', 'donnees-demo');
const models = path.join(data, 'modeles');
fs.rmSync(data, { recursive: true, force: true });
execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'dessiner.ps1'), '-Dossier', models]);

// Ajoute la date de prise de vue dans le JPEG.
function dated(jpeg, date, camera, lens) {
  const p = (n) => String(n).padStart(2, '0');
  const text = `${date.getFullYear()}:${p(date.getMonth() + 1)}:${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}\0`;
  // Un petit bloc TIFF : date, appareil, objectif.
  const fields = [[0x0110, camera + '\0'], [0x0132, text], [0xa434, lens + '\0']];
  const head = Buffer.alloc(10 + fields.length * 12 + 4);
  head.write('II', 0);
  head.writeUInt16LE(42, 2);
  head.writeUInt32LE(8, 4);
  head.writeUInt16LE(fields.length, 8);
  let offset = head.length;
  const values = fields.map(([tag, value], i) => {
    const bytes = Buffer.from(value, 'latin1');
    head.writeUInt16LE(tag, 10 + i * 12);
    head.writeUInt16LE(2, 12 + i * 12);
    head.writeUInt32LE(bytes.length, 14 + i * 12);
    head.writeUInt32LE(offset, 18 + i * 12);
    offset += bytes.length;
    return bytes;
  });
  const tiff = Buffer.concat([head, ...values]);
  const header = Buffer.alloc(10);
  header.writeUInt16BE(0xffe1, 0);
  header.writeUInt16BE(tiff.length + 8, 2);
  header.write('Exif\0\0', 4, 'latin1');
  return Buffer.concat([jpeg.subarray(0, 2), header, tiff, jpeg.subarray(2)]);
}

let number = 1000;
const GEAR = [['NIKON D750', '24-70mm f/2.8'], ['NIKON D750', '70-200mm f/4'], ['Canon EOS R6', 'RF 50mm F1.8']];
function shoot(root, date, scenes, byDate = true, name = '', gear = 0) {
  const p = (n) => String(n).padStart(2, '0');
  const folder = byDate ? path.join(root, String(date.getFullYear()), `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}` + (name && ` ${name}`)) : root;
  fs.mkdirSync(folder, { recursive: true });
  let time = date.getTime();
  for (const [scene, kinds] of scenes) {
    for (const kind of kinds) {
      const jpeg = fs.readFileSync(path.join(models, `scene${scene}-${kind === 'n' ? 'nette' : 'floue'}.jpg`));
      fs.writeFileSync(path.join(folder, `DSC_${number++}.jpg`), dated(jpeg, new Date(time), ...GEAR[gear]));
      time += 1000;
    }
    time += 90000;
  }
}

const now = new Date();
const ago = (years, days = 0) => new Date(now.getFullYear() - years, now.getMonth(), now.getDate() + days, 10, 15);
const library = path.join(data, 'Photos');
shoot(library, ago(7), [[0, 'n']], true, 'Bretagne', 2);
shoot(library, ago(3), [[1, 'n']], true, '', 1);
shoot(library, new Date(now.getFullYear() - 2, 11, 24, 18, 0), [[4, 'nn']], true, 'Noël', 1);
shoot(library, ago(0, -3), [[2, 'nfn'], [3, 'fnff'], [5, 'n']]);
shoot(path.join(data, 'Carte SD', 'DCIM', '100DEMO'), ago(0, -1), [[0, 'fnn'], [1, 'nf'], [4, 'n']], false);
fs.mkdirSync(path.join(data, 'Disque externe'), { recursive: true });
// Un doublon, des réglages Adobe factices, un faux Photoshop (jamais lancé en démonstration).
const christmas = path.join(library, String(now.getFullYear() - 2), `${now.getFullYear() - 2}-12-24 Noël`);
const first = fs.readdirSync(christmas)[0];
fs.mkdirSync(path.join(library, 'À trier plus tard'), { recursive: true });
fs.copyFileSync(path.join(christmas, first), path.join(library, 'À trier plus tard', first.replace('.jpg', ' - Copie.jpg')));
for (const file of ['AppData/Adobe/Lightroom/Develop Presets/Mon noir et blanc.xmp', 'AppData/Adobe/CameraRaw/Settings/Couleurs chaudes.xmp',
  'AppData/Adobe/Adobe Photoshop 2025/Presets/Brushes/Pinceaux.abr', 'Catalogue Lightroom/Mes photos.lrcat', 'Programmes/Adobe/Adobe Photoshop 2025/Photoshop.exe']) {
  fs.mkdirSync(path.dirname(path.join(data, file)), { recursive: true });
  fs.writeFileSync(path.join(data, file), 'exemple');
}
const prefs = path.join(data, 'AppData', 'Adobe', 'Lightroom', 'Preferences', 'Lightroom Classic CC 7 Preferences.agprefs');
fs.mkdirSync(path.dirname(prefs), { recursive: true });
fs.writeFileSync(prefs, `libraryToLoad20 = "${path.join(data, 'Catalogue Lightroom', 'Mes photos.lrcat').replace(/\\/g, '\\\\')}",\n`);
// Faux fichiers de tailles variées, pour illustrer l'espace de stockage.
for (const [folder, megas] of [['Anciennes photos', 42], ['Vidéos', 23], ['Logiciels', 14], ['Caches Lightroom', 10], ['Téléchargements', 5], ['Documents', 2]]) {
  fs.mkdirSync(path.join(data, folder), { recursive: true });
  const file = path.join(data, folder, 'exemple.bin');
  fs.writeFileSync(file, '');
  fs.truncateSync(file, megas * 1024 * 1024);
}
fs.mkdirSync(path.join(data, 'cadeau'), { recursive: true });
fs.writeFileSync(path.join(data, 'cadeau', 'mot.json'), JSON.stringify({ message: 'Joyeux Noël Toto !\nVoici un atelier rien que pour tes photos.\n(Ceci est un exemple de message.)', de: 'De ta part' }));
fs.copyFileSync(path.join(models, 'scene4-nette.jpg'), path.join(data, 'cadeau', 'photo.jpg'));
fs.rmSync(models, { recursive: true, force: true });
console.log('Démonstration prête.');
