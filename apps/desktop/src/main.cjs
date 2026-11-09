const path = require('node:path');
const { access } = require('node:fs/promises');
const { app, BrowserWindow, Menu, net, protocol, session } = require('electron');
const { APP_URL, createAssetHandler } = require('./protocol.cjs');

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

function createWindow({ show = true } = {}) {
  const window = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 390,
    minHeight: 600,
    title: 'Messenger',
    backgroundColor: '#101820',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    },
  });
  // Новые окна и переходы на внешние страницы этому клиенту не требуются.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== APP_URL) event.preventDefault();
  });
  window.webContents.on('will-redirect', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  if (show) window.once('ready-to-show', () => window.show());
  return window;
}

async function start({ show = true, webRoot } = {}) {
  await app.whenReady();
  const root = webRoot ?? (app.isPackaged
    ? path.join(process.resourcesPath, 'web')
    : path.resolve(__dirname, '../../web/dist'));
  await access(path.join(root, 'index.html'));
  protocol.handle('app', createAssetHandler(root, (url) => net.fetch(url)));
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (event, item, contents) => {
    // Разрешаем только локальный blob, созданный клиентом после авторизованной загрузки.
    if (contents?.getURL() !== APP_URL || !item.getURL().startsWith(`blob:${APP_URL}`)) {
      event.preventDefault();
    }
  });
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]) : Menu.buildFromTemplate([{ role: 'editMenu' }, { role: 'viewMenu' }]));

  const window = createWindow({ show });
  await window.loadURL(APP_URL);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const next = createWindow();
      next.loadURL(APP_URL).catch((error) => { console.error('Ошибка загрузки окна:', error); next.close(); });
    }
  });
  return window;
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

if (require.main === module) {
  start().catch((error) => {
    console.error('Не удалось запустить Messenger. Выполните npm run dev:desktop.', error);
    app.exit(1);
  });
}

module.exports = { start, createWindow };
