// Appels à Windows (PowerShell et explorateur).
const { execFile, spawn } = require('child_process');
const fs = require('fs');

function powershell(script, timeout = 120000) {
  const full = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference="Stop"; ' + script;
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(full, 'utf16le').toString('base64')],
      { timeout, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => (err ? reject(err) : resolve(stdout.trim())));
  });
}

async function pickFolder(start = '') {
  return powershell(
    'Add-Type -AssemblyName System.Windows.Forms; ' +
    '$o = New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; ' +
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog; ' +
    `$d.SelectedPath = '${start.replace(/['\u2018\u2019]/g, '$&$&')}'; ` +
    'if ($d.ShowDialog($o) -eq "OK") { $d.SelectedPath }', 600000);
}

async function pickImage() {
  return powershell(
    'Add-Type -AssemblyName System.Windows.Forms; ' +
    '$o = New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; ' +
    '$d = New-Object System.Windows.Forms.OpenFileDialog; $d.Filter = "Photos JPEG|*.jpg;*.jpeg"; ' +
    'if ($d.ShowDialog($o) -eq "OK") { $d.FileName }', 600000);
}

async function pickProgram() {
  return powershell(
    'Add-Type -AssemblyName System.Windows.Forms; ' +
    '$o = New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; ' +
    '$d = New-Object System.Windows.Forms.OpenFileDialog; $d.Filter = "Programme|*.exe"; ' +
    'if ($d.ShowDialog($o) -eq "OK") { $d.FileName }', 600000);
}

// Ouvre un fichier avec un programme précis (Photoshop).
const launch = (program, file) => new Promise((resolve, reject) => {
  const child = spawn(program, [file], { detached: true, stdio: 'ignore' });
  child.once('error', () => reject(new Error('Impossible de lancer ce programme.')));
  child.once('spawn', () => { child.unref(); resolve(); });
});

function drives() {
  const list = [];
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = letter + ':\\';
    try {
      const s = fs.statfsSync(root);
      if (s.blocks) list.push({ root, total: s.blocks * s.bsize, free: s.bavail * s.bsize });
    } catch { /* pas de disque à cette lettre */ }
  }
  return list;
}

const cards = () => drives().filter((d) => d.root !== 'C:\\' && fs.existsSync(d.root + 'DCIM')).map((d) => d.root + 'DCIM');

const open = (target) => spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref();

module.exports = { pickFolder, pickImage, pickProgram, launch, drives, cards, open };
