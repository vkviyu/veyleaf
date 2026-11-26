import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type {
  BrowserWindow,
  Session,
  WebContentsView,
  WebContentsViewConstructorOptions,
} from 'electron';
import { OriginalPage } from '../apps/desktop/main/original-page';
import {
  allowedPageRequest,
  clipPageBounds,
  originalURL,
  pageAction,
  pageBounds,
  pageID,
} from '../apps/desktop/main/original-page-policy';
import type { OriginalPageState, PageBounds } from '../contracts/original-page';

test('original page policy rejects local endpoints, credentials, custom protocols and malformed geometry', () => {
  for (const url of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,test',
    'ftp://example.com/a',
    'https://user:pass@example.com/',
    'http://localhost/',
    'https://a.localhost/',
    'http://127.1/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://10.0.0.1/',
    'http://192.168.1.1/',
    'http://172.16.0.1/',
    'http://100.64.0.1/',
    'http://169.254.169.254/',
    'http://[fd00::1]/',
    'http://[fe80::1]/',
    'https://printer.local/',
    'http://intranet/',
    'https://example.com:8443/',
    'https://example.com@localhost/',
  ])
    assert.throws(() => originalURL(url), url);
  assert.equal(originalURL('https://example.com/a'), 'https://example.com/a');
  assert.equal(originalURL('http://www.ruanyifeng.com/a'), 'http://www.ruanyifeng.com/a');
  assert.equal(originalURL('https://[2606:4700:4700::1111]/'), 'https://[2606:4700:4700::1111]/');
  assert.equal(allowedPageRequest('wss://example.com/socket'), true);
  assert.equal(allowedPageRequest('ws://127.0.0.1/socket'), false);
  assert.equal(allowedPageRequest('file:///etc/passwd'), false);
  assert.equal(allowedPageRequest('data:image/png;base64,aA=='), true);
  assert.throws(() => pageID('../app'));
  assert.throws(() => pageAction('executeJavaScript'));
  assert.throws(() => pageAction({ toString: () => 'reload' }));
  for (const width of [NaN, Infinity, -1, '100', 100000])
    assert.throws(() => pageBounds({ x: 0, y: 0, width, height: 100 }));
  assert.deepEqual(clipPageBounds({ x: 100, y: 100, width: 800, height: 800 }, 1.5, 1000, 900), {
    x: 150,
    y: 150,
    width: 850,
    height: 750,
  });
});

class FakeContents extends EventEmitter {
  dead = false;
  requests: string[] = [];
  stops = 0;
  focused = false;
  historyBack = false;
  historyForward = false;
  backCalls = 0;
  forwardCalls = 0;
  popup!: (details: { url: string }) => { action: string };
  messages: OriginalPageState[] = [];
  navigationHistory = {
    canGoBack: () => this.historyBack,
    canGoForward: () => this.historyForward,
    goBack: () => {
      this.backCalls++;
    },
    goForward: () => {
      this.forwardCalls++;
    },
  };
  isDestroyed() {
    return this.dead;
  }
  getZoomFactor() {
    return 1;
  }
  send(_channel: string, state: OriginalPageState) {
    this.messages.push(state);
  }
  focus() {
    this.focused = true;
  }
  loadURL(url: string) {
    this.requests.push(url);
    this.emit('did-start-navigation', { url, isMainFrame: true, isSameDocument: false });
    return Promise.resolve();
  }
  stop() {
    this.stops++;
  }
  close() {
    this.dead = true;
    this.emit('destroyed');
  }
  setWindowOpenHandler(handler: FakeContents['popup']) {
    this.popup = handler;
  }
}
class FakeView {
  webContents = new FakeContents();
  visible = false;
  bounds: PageBounds | null = null;
  setVisible(visible: boolean) {
    this.visible = visible;
  }
  setBounds(bounds: PageBounds) {
    this.bounds = bounds;
  }
}
class FakeSession extends EventEmitter {
  check = (..._args: unknown[]) => true;
  permission = (
    _contents: unknown,
    _permission: string,
    _callback: (allowed: boolean) => void,
  ) => {};
  device = () => true;
  request = (_details: { url: string }, _callback: (result: { cancel: boolean }) => void) => {};
  setPermissionCheckHandler(handler: FakeSession['check']) {
    this.check = handler;
  }
  setPermissionRequestHandler(handler: FakeSession['permission']) {
    this.permission = handler;
  }
  setDevicePermissionHandler(handler: FakeSession['device']) {
    this.device = handler;
  }
  webRequest = {
    onBeforeRequest: (handler: FakeSession['request']) => {
      this.request = handler;
    },
  };
}
function fixture() {
  const owner = Object.assign(new EventEmitter(), {
    webContents: new FakeContents(),
    getContentSize: () => [1200, 800],
    isDestroyed: () => false,
    contentView: { addChildView: (_view: unknown) => {}, removeChildView: (_view: unknown) => {} },
  });
  const remote = new FakeSession();
  const views: FakeView[] = [];
  const options: WebContentsViewConstructorOptions[] = [];
  const controller = new OriginalPage(
    owner as unknown as BrowserWindow,
    (value) => {
      options.push(value);
      const view = new FakeView();
      views.push(view);
      return view as unknown as WebContentsView;
    },
    remote as unknown as Session,
  );
  return {
    owner,
    remote,
    views,
    options,
    controller,
    state: () => owner.webContents.messages.at(-1)!,
  };
}
const firstID = 'a'.repeat(36),
  secondID = 'b'.repeat(36);
const bounds = { x: 500, y: 200, width: 700, height: 600 };

test('original view is sandboxed without preload, denies permissions/downloads and requires explicit popup navigation', () => {
  const f = fixture();
  try {
    f.controller.open(firstID, 'https://example.com/article', bounds);
    const preferences = f.options[0].webPreferences!;
    assert.equal(preferences.preload, undefined);
    assert.equal(preferences.session, f.remote);
    assert.equal(preferences.nodeIntegration, false);
    assert.equal(preferences.nodeIntegrationInSubFrames, false);
    assert.equal(preferences.contextIsolation, true);
    assert.equal(preferences.sandbox, true);
    assert.equal(preferences.webSecurity, true);
    assert.equal(preferences.webviewTag, false);
    assert.equal(f.remote.check(), false);
    assert.equal(f.remote.device(), false);
    f.remote.permission(null, 'local-network-access', (allowed) => assert.equal(allowed, false));
    f.remote.permission(null, 'media', (allowed) => assert.equal(allowed, false));
    f.remote.request({ url: 'http://127.0.0.1/api/reading' }, (result) =>
      assert.equal(result.cancel, true),
    );
    const contents = f.views[0].webContents;
    assert.deepEqual(contents.popup({ url: 'https://example.org/new' }), { action: 'deny' });
    assert.equal(
      contents.requests.length,
      1,
      'popup must not automatically navigate or launch anything',
    );
    assert.equal(f.state().popupURL, 'https://example.org/new');
    f.controller.action(firstID, 'open-popup');
    assert.equal(contents.requests.at(-1), 'https://example.org/new');
    let prevented = false;
    f.remote.emit('will-download', {
      preventDefault: () => {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    assert.match(f.state().notice, /阻止网站下载/);
    contents.emit('will-redirect', {
      isMainFrame: true,
      url: 'file:///etc/passwd',
      preventDefault: () => {
        prevented = true;
      },
    });
    assert.match(f.state().error, /已阻止/);
    assert.equal(f.views[0].visible, false);
  } finally {
    f.controller.close();
  }
});

test('native page state, failure recovery, scoped close and parent lifecycle remain coherent', () => {
  const f = fixture();
  try {
    f.controller.open(firstID, 'https://example.com/article', bounds);
    const first = f.views[0];
    assert.equal(first.visible, false);
    first.webContents.historyBack = true;
    first.webContents.emit('did-navigate', {}, 'https://example.com/article');
    first.webContents.emit('did-stop-loading');
    assert.equal(first.visible, true);
    assert.equal(f.state().loading, false);
    assert.equal(f.state().canGoBack, true);
    f.controller.action(firstID, 'back');
    assert.equal(first.webContents.backCalls, 1);
    first.webContents.emit(
      'did-fail-load',
      {},
      -202,
      'certificate error',
      'https://example.com/',
      true,
    );
    assert.equal(first.visible, false);
    assert.match(f.state().error, /不会跳过证书验证/);
    f.controller.action(firstID, 'reload');
    assert.equal(f.state().error, '');
    f.controller.action(firstID, 'stop');
    assert.match(f.state().error, /已停止加载/);
    f.controller.open(secondID, 'https://example.org/other', bounds);
    assert.equal(
      first.webContents.dead,
      true,
      'opening another page destroys the previous native contents',
    );
    const second = f.views[1];
    f.controller.close(firstID);
    assert.equal(second.webContents.dead, false, 'late close cannot destroy a newer view');
    f.controller.resize(firstID, { x: 0, y: 0, width: 0, height: 0 });
    assert.deepEqual(second.bounds, bounds);
    f.controller.resize(secondID, { ...bounds, width: 9000 });
    assert.equal(second.bounds?.width, 700);
    second.webContents.emit(
      'before-input-event',
      { preventDefault() {} },
      { type: 'keyDown', key: 'Escape' },
    );
    assert.equal(second.webContents.dead, true);
    assert.equal(f.state().closed, true);
    assert.equal(f.owner.webContents.focused, true);
    f.controller.open(firstID, 'https://example.com/', bounds);
    f.owner.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    assert.equal(
      f.views[2].webContents.dead,
      true,
      'reloading the app cannot orphan a native website view',
    );
  } finally {
    f.controller.close();
  }
});

test('loading deadlines fail an uncommitted page but preserve an already displayed website', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  try {
    f.controller.open(firstID, 'https://example.com/', bounds);
    t.mock.timers.tick(35_001);
    assert.match(f.state().error, /加载超时/);
    f.controller.action(firstID, 'reload');
    f.views[0].webContents.emit('did-navigate', {}, 'https://example.com/');
    t.mock.timers.tick(35_001);
    assert.equal(f.state().error, '');
    assert.equal(f.state().loading, false);
    assert.match(f.state().notice, /仍可阅读/);
    assert.equal(f.views[0].visible, true);
  } finally {
    f.controller.close();
  }
});
