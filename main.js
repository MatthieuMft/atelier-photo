// Application Windows : la fenêtre de L'atelier, au-dessus du même moteur que la démonstration.
const { app, BrowserWindow, Menu, dialog, nativeTheme, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { autoUpdater } = require('electron-updater');
const windows = require('./lib/windows');

// Les réglages vont dans le profil de l'utilisateur : le dossier du programme n'est pas modifiable.
process.env.ATELIER_DATA ||= path.join(app.getPath('userData'), 'donnees');

let win = null;

// Une nouvelle version publiée sur GitHub est téléchargée en arrière-plan, puis installée.
function watchUpdates(server) {
  if (!app.isPackaged) return;
  const log = (text) => {
    fs.mkdirSync(process.env.ATELIER_DATA, { recursive: true });
    fs.appendFileSync(path.join(process.env.ATELIER_DATA, 'mises-a-jour.log'), `${new Date().toISOString()} ${text}\n`);
  };
  autoUpdater.on('update-not-available', () => log('à jour'));
  autoUpdater.on('update-available', (info) => log(`disponible ${info.version}`));
  autoUpdater.on('error', (error) => log(`erreur ${error.message.split('\n')[0]}`));
  autoUpdater.on('update-downloaded', async (info) => {
    log(`téléchargée ${info.version}`);
    const { response } = await dialog.showMessageBox(win, {
      type: 'info', title: 'L’atelier', message: 'Une nouvelle version de L’atelier est prête.',
      detail: 'Elle s’installera de toute façon à la prochaine fermeture.', buttons: ['Redémarrer maintenant', 'Plus tard'], defaultId: 0, cancelId: 1,
    });
    if (response === 0 && !server.isCopying()) autoUpdater.quitAndInstall(true, true);
  });
  // Sans Internet, L'atelier démarre normalement.
  autoUpdater.checkForUpdates().catch(() => {});
}

async function start() {
  process.env.ATELIER_PHOTOS ||= app.getPath('pictures');

  // Fenêtres Windows natives à la place des appels de la version navigateur.
  windows.pickFolder = async (defaultPath) => {
    const result = await dialog.showOpenDialog(win, { title: 'Choisis un dossier', defaultPath, properties: ['openDirectory', 'createDirectory'] });
    return result.canceled ? '' : result.filePaths[0];
  };
  windows.pickImage = async () => {
    const result = await dialog.showOpenDialog(win, { title: 'Choisis une photo', filters: [{ name: 'Photos JPEG', extensions: ['jpg', 'jpeg'] }], properties: ['openFile'] });
    return result.canceled ? '' : result.filePaths[0];
  };
  windows.open = (target) => shell.openPath(target);

  const server = require('./server');
  const url = await server.ready;

  nativeTheme.themeSource = 'dark';
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1200, height: 820, minWidth: 900, minHeight: 640,
    title: 'L’atelier', backgroundColor: '#262626', show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  // La fenêtre n'affiche que L'atelier.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('close', (event) => {
    if (!server.isCopying()) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', title: 'L’atelier', message: 'Une copie de photos est en cours.',
      detail: 'Si tu fermes maintenant, elle sera interrompue.', buttons: ['Attendre', 'Fermer quand même'], defaultId: 0, cancelId: 0,
    });
    if (choice === 0) event.preventDefault();
  });
  await win.loadURL(url);
  watchUpdates(server);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch((error) => {
    dialog.showErrorBox('L’atelier n’a pas pu démarrer', error.message);
    app.quit();
  });
}
