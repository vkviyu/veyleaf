import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  session,
  WebContentsView,
} from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LocalService } from './local-service';
import { articleID, externalURL, layoutMode, readingPatch, searchQuery } from './validation';
import { OriginalPage } from './original-page';
import { originalURL, pageID, pageBounds, pageAction } from './original-page-policy';

app.setName('Veyleaf');
app.setPath('userData', path.join(app.getPath('appData'), 'Veyleaf'));
const service = new LocalService();
let window: BrowserWindow | null = null;
let closingAllowed = false;
let originalPage: OriginalPage | null = null;
const root = path.resolve(__dirname, '../..');
const devURL = process.env.VEYLEAF_DEV_URL;
const rendererURL = devURL
  ? new URL(devURL).href
  : pathToFileURL(path.join(root, 'dist/renderer/index.html')).href;

function installIPC() {
  const handle = (name: string, action: (...args: unknown[]) => unknown) => {
    ipcMain.handle(`veyleaf:${name}`, (event, ...args: unknown[]) => {
      if (
        !window ||
        event.sender !== window.webContents ||
        event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== rendererURL
      )
        throw new Error('拒绝未受信任的页面调用');
      return action(...args);
    });
  };
  handle('snapshot', () => service.request('/api/snapshot'));
  handle('get-layout', () => service.request('/api/preferences/layout'));
  handle('set-layout', (layout) =>
    service.request('/api/preferences/layout', 'PUT', { layout: layoutMode(layout) }),
  );
  handle('article', (id) => service.request(`/api/articles/${articleID(id)}`));
  handle('image', (id, imageId, cacheOnly) => {
    if (
      typeof imageId !== 'string' ||
      !/^[a-f0-9]{64}$/.test(imageId) ||
      typeof cacheOnly !== 'boolean'
    )
      throw new Error('图片参数无效');
    return service.request(
      `/api/articles/${articleID(id)}/images/${imageId}?cache_only=${cacheOnly}`,
    );
  });
  handle('refresh', () => service.request('/api/refresh', 'POST'));
  handle('reading', (id, patch) =>
    service.request(`/api/articles/${articleID(id)}/reading`, 'PATCH', readingPatch(patch)),
  );
  handle('search', (query) =>
    service.request(`/api/articles?q=${encodeURIComponent(searchQuery(query))}`),
  );
  handle('external', (url) => shell.openExternal(externalURL(url)));
  handle('original-open', (id, url, bounds) =>
    originalPage?.open(pageID(id), originalURL(url), pageBounds(bounds)),
  );
  handle('original-resize', (id, bounds) => originalPage?.resize(pageID(id), pageBounds(bounds)));
  handle('original-action', (id, action) => originalPage?.action(pageID(id), pageAction(action)));
  handle('original-close', (id) => originalPage?.close(pageID(id)));
  handle('finish-close', () => {
    closingAllowed = true;
    setImmediate(() => window?.close());
  });
}

function createWindow() {
  window = new BrowserWindow({
    title: 'Veyleaf',
    width: 1440,
    height: 940,
    minWidth: 920,
    minHeight: 640,
    backgroundColor: '#f8f7f3',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 20, y: 20 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  contents.session.setPermissionCheckHandler(() => false);
  originalPage = new OriginalPage(
    window,
    (options) => new WebContentsView(options),
    session.fromPartition('veyleaf-original', { cache: false }),
  );
  window.on('closed', () => {
    window = null;
    originalPage = null;
  });
  window.on('close', (event) => {
    if (!closingAllowed && !contents.isCrashed()) {
      event.preventDefault();
      contents.send('veyleaf:close-requested');
    }
  });
  void window.loadURL(rendererURL);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    window?.show();
    window?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      await service.start(path.join(root, 'dist/veyleaf-service'), path.join(root, '.local'));
      installIPC();
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: 'Veyleaf',
            submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'quit' }],
          },
          { role: 'editMenu' },
          {
            label: 'View',
            submenu: [
              { role: 'resetZoom' },
              { role: 'zoomIn' },
              { role: 'zoomOut' },
              { role: 'toggleDevTools' },
            ],
          },
          { role: 'windowMenu' },
        ]),
      );
      createWindow();
      app.on('activate', () => {
        if (!window) createWindow();
      });
    })
    .catch((error) => {
      dialog.showErrorBox('Veyleaf 无法启动', String(error));
      app.quit();
    });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => service.stop());
}
