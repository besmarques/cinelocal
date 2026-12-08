const { app, BrowserWindow, ipcMain, session, Menu } = require('electron');
const { join, dirname } = require('node:path');
const { pathToFileURL } = require('node:url');
const catalog = require('./catalog.cjs');

const entry = join(__dirname, '../dist/index.html');
const icon = join(__dirname, '../dist/icon.png');
const entryUrl = pathToFileURL(entry).href;
let window;
let player;

function savedKeyPath() {
  return join(app.getPath('userData'), 'tmdb.env');
}

function envPaths() {
  let folder = app.getAppPath();
  if (app.isPackaged) {
    folder = dirname(app.getPath('exe'));
    if (process.platform === 'win32') folder = process.env.PORTABLE_EXECUTABLE_DIR || folder;
    if (process.platform === 'darwin') folder = join(folder, '../../..');
  }
  const profiles = [app.getPath('userData'), ...['Cinema Local', 'cinema-local']
    .map(name => join(app.getPath('appData'), name))];
  return [savedKeyPath(), join(folder, '.env'), join(profiles[0], '.env'),
    ...profiles.slice(1).flatMap(profile => [join(profile, 'tmdb.env'), join(profile, '.env')])];
}

function blockPermissions(profile) {
  profile.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  profile.setPermissionCheckHandler(() => false);
}

function showPlayer(url, title) {
  const origin = new URL(url).origin;
  if (!player || player.isDestroyed()) {
    const profile = session.fromPartition('persist:cinema-player');
    blockPermissions(profile);
    player = new BrowserWindow({
      parent: window, width: 1100, height: 690, minWidth: 480, minHeight: 320,
      title: 'Reprodução', backgroundColor: '#0b0d12', autoHideMenuBar: true, icon,
      webPreferences: { session: profile, sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    player.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const allowPlayerOrigin = (event, destination) => {
      const target = typeof destination === 'string' ? destination : event.url;
      try {
        if (new URL(target).origin === origin) return;
      } catch {}
      event.preventDefault();
    };
    player.webContents.on('will-navigate', allowPlayerOrigin);
    player.webContents.on('will-redirect', (event, destination, _inPlace, isMainFrame) => {
      if (isMainFrame !== false && event.isMainFrame !== false) allowPlayerOrigin(event, destination);
    });
    player.on('page-title-updated', event => event.preventDefault());
    player.on('closed', () => { player = null; });
  }
  player.setTitle(typeof title === 'string' ? title.slice(0, 180) : 'Reprodução');
  const currentPlayer = player;
  return currentPlayer.loadURL(url).catch(error => {
    if (/ERR_ABORTED/.test(error.message)) return;
    if (player === currentPlayer && !currentPlayer.isDestroyed()) currentPlayer.close();
    throw new Error('Não foi possível abrir o leitor VidNest.');
  });
}

function createWindow() {
  window = new BrowserWindow({
    width: 1350, height: 920, minWidth: 560, minHeight: 590, backgroundColor: '#0e1016', icon,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('closed', () => { window = null; });
  window.loadFile(entry);
}

app.whenReady().then(() => {
  blockPermissions(session.defaultSession);
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]) : null);
  const channels = {
    popular: type => catalog.popular(type, envPaths()),
    search: (type, query, page) => catalog.search(type, query, page, envPaths()),
    genres: type => catalog.genres(type, envPaths()),
    discover: (type, filters, page) => catalog.discover(type, filters, page, envPaths()),
    details: (type, id) => catalog.details(type, id, envPaths()),
    episodes: (id, season) => catalog.episodes(id, season, envPaths()),
    animeSeasons: id => catalog.animeSeasons(id),
    animeEpisodeTitles: (id, malId) => catalog.animeEpisodeTitles(id, malId),
    kitsuAnimeId: id => catalog.kitsuAnimeId(id),
    kitsuEpisodeTitles: (id, page) => catalog.kitsuEpisodeTitles(id, page),
    play: selection => showPlayer(catalog.playbackUrl(selection), selection.title),
    config: () => catalog.config(envPaths()),
    saveKey: key => catalog.saveKey(key, savedKeyPath())
  };
  for (const [channel, handler] of Object.entries(channels)) {
    ipcMain.handle('cinema:' + channel, async (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame?.parent || event.senderFrame?.url !== entryUrl) {
        return { error: 'Pedido indisponível.' };
      }
      try { return { data: await handler(...args) }; }
      catch (error) { return { error: error.message }; }
    });
  }
  createWindow();
  app.on('activate', () => { if (!window) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
