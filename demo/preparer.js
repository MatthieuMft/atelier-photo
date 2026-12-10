// (Re)crée le bac à sable de démonstration : fausses photos, fausse carte SD, faux disque externe.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const data = path.join(__dirname, '..', 'donnees-demo');
const models = path.join(data, 'modeles');
fs.rmSync(data, { recursive: true, force: true });
execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'dessiner.ps1'), '-Dossier', models]);

// Ajoute la date de prise de vue dans le JPEG.
function dated(jpeg, date) {
  const p = (n) => String(n).padStart(2, '0');
  const text = `${date.getFullYear()}:${p(date.getMonth() + 1)}:${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}\0`;
  const tiff = Buffer.alloc(46);
  tiff.write('II', 0);
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0132, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(20, 14);
  tiff.writeUInt32LE(26, 18);
  tiff.write(text, 26, 'latin1');
  const header = Buffer.alloc(10);
  header.writeUInt16BE(0xffe1, 0);
  header.writeUInt16BE(tiff.length + 8, 2);
  header.write('Exif\0\0', 4, 'latin1');
  return Buffer.concat([jpeg.subarray(0, 2), header, tiff, jpeg.subarray(2)]);
}

let number = 1000;
function shoot(root, date, scenes, byDate = true) {
  const p = (n) => String(n).padStart(2, '0');
  const folder = byDate ? path.join(root, String(date.getFullYear()), `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`) : root;
  fs.mkdirSync(folder, { recursive: true });
  let time = date.getTime();
  for (const [scene, kinds] of scenes) {
    for (const kind of kinds) {
      const jpeg = fs.readFileSync(path.join(models, `scene${scene}-${kind === 'n' ? 'nette' : 'floue'}.jpg`));
      fs.writeFileSync(path.join(folder, `DSC_${number++}.jpg`), dated(jpeg, new Date(time)));
      time += 1000;
    }
    time += 90000;
  }
}

const now = new Date();
const ago = (years, days = 0) => new Date(now.getFullYear() - years, now.getMonth(), now.getDate() + days, 10, 15);
const library = path.join(data, 'Photos');
shoot(library, ago(7), [[0, 'n']]);
shoot(library, ago(3), [[1, 'n']]);
shoot(library, new Date(now.getFullYear() - 2, 11, 24, 18, 0), [[4, 'nn']]);
shoot(library, ago(0, -3), [[2, 'nfn'], [3, 'fnff'], [5, 'n']]);
shoot(path.join(data, 'Carte SD', 'DCIM', '100DEMO'), ago(0, -1), [[0, 'fnn'], [1, 'nf'], [4, 'n']], false);
fs.mkdirSync(path.join(data, 'Disque externe'), { recursive: true });
// Faux fichiers de tailles variées, pour illustrer l'espace de stockage.
for (const [folder, megas] of [['Anciennes photos', 42], ['Vidéos', 23], ['Logiciels', 14], ['Caches Lightroom', 10], ['Téléchargements', 5], ['Documents', 2]]) {
  fs.mkdirSync(path.join(data, folder), { recursive: true });
  const file = path.join(data, folder, 'exemple.bin');
  fs.writeFileSync(file, '');
  fs.truncateSync(file, megas * 1024 * 1024);
}
fs.mkdirSync(path.join(data, 'cadeau'), { recursive: true });
fs.writeFileSync(path.join(data, 'cadeau', 'mot.json'), JSON.stringify({ message: 'Joyeux Noël Papa !\nVoici un atelier rien que pour tes photos.\n(Ceci est un exemple de message.)', de: 'De ta part' }));
fs.copyFileSync(path.join(models, 'scene4-nette.jpg'), path.join(data, 'cadeau', 'photo.jpg'));
fs.rmSync(models, { recursive: true, force: true });
console.log('Démonstration prête.');
