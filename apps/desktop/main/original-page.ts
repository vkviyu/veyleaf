import type {
  BrowserWindow,
  Session,
  WebContentsView,
  WebContentsViewConstructorOptions,
} from 'electron';
import type {
  OriginalPageState,
  PageBounds,
  OriginalPageAction,
} from '../../../contracts/original-page';
import { allowedPageRequest, clipPageBounds, originalURL } from './original-page-policy';

interface ActivePage {
  view: WebContentsView;
  state: OriginalPageState;
  bounds: PageBounds;
  committed: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** Owns exactly one unprivileged website view. The app renderer owns its surrounding chrome. */
export class OriginalPage {
  private active: ActivePage | null = null;

  constructor(
    private owner: BrowserWindow,
    private createView: (options: WebContentsViewConstructorOptions) => WebContentsView,
    remoteSession: Session,
  ) {
    this.remoteSession = remoteSession;
    remoteSession.setPermissionCheckHandler(() => false);
    remoteSession.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false),
    );
    remoteSession.setDevicePermissionHandler(() => false);
    remoteSession.webRequest.onBeforeRequest((details, callback) =>
      callback({ cancel: !allowedPageRequest(details.url) }),
    );
    remoteSession.on('will-download', (event) => {
      event.preventDefault();
      if (this.active) {
        this.active.state.notice = '已阻止网站下载文件。需要下载时，请主动在外部浏览器打开。';
        this.publish(this.active);
      }
    });
    owner.on('resize', () => {
      if (this.active) this.layout(this.active);
    });
    owner.on('closed', () => this.close());
    owner.webContents.on('render-process-gone', () => this.close());
    // A renderer reload must not leave an orphan native view over the fresh app UI.
    owner.webContents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) this.close();
    });
  }
  private remoteSession: Session;

  open(id: string, url: string, bounds: PageBounds): void {
    url = originalURL(url);
    this.close();
    const view = this.createView({
      webPreferences: {
        session: this.remoteSession,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        nodeIntegrationInWorker: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        webviewTag: false,
        allowRunningInsecureContent: false,
        navigateOnDragDrop: false,
        disableDialogs: true,
        spellcheck: false,
        // No preload, no app API, no shared app session.
      },
    });
    const page: ActivePage = {
      view,
      bounds,
      committed: false,
      state: {
        id,
        url,
        loading: true,
        error: '',
        notice: '',
        popupURL: '',
        canGoBack: false,
        canGoForward: false,
        closed: false,
      },
    };
    this.active = page;
    view.setVisible(false);
    this.owner.contentView.addChildView(view);
    this.layout(page);
    const contents = view.webContents;
    const refresh = () => this.publish(page);
    const guard = (event: { url: string; isMainFrame: boolean; preventDefault(): void }) => {
      // about:blank/data/blob may be normal subframes, but are not navigable original pages.
      const allowed = event.isMainFrame
        ? this.isNavigable(event.url)
        : allowedPageRequest(event.url);
      if (!allowed) {
        event.preventDefault();
        if (event.isMainFrame) {
          this.fail(page, '已阻止非公网网页链接或应用唤起；未打开其他程序。可以返回阅读版。');
        }
      }
    };
    contents.on('will-frame-navigate', guard);
    contents.on('will-redirect', guard);
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler((details) => {
      if (this.active === page) {
        page.state.popupURL = this.isNavigable(details.url) ? originalURL(details.url) : '';
        page.state.notice = page.state.popupURL
          ? '网站请求打开新页面；由你决定是否在此处打开。'
          : '已阻止网站弹窗或应用唤起。';
        refresh();
      }
      return { action: 'deny' };
    });
    contents.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument || !this.isNavigable(details.url)) return;
      page.state.url = details.url;
      page.state.error = '';
      page.state.notice = '';
      page.state.popupURL = '';
      page.state.loading = true;
      page.committed = false;
      clearTimeout(page.timer);
      page.timer = setTimeout(() => {
        if (this.active !== page) return;
        contents.stop();
        if (page.committed) {
          page.state.loading = false;
          page.state.notice = '部分网页资源加载较慢，已停止继续等待；已显示的页面仍可阅读。';
          refresh();
        } else this.fail(page, '网页加载超时。可以重试、返回阅读版，或在外部浏览器打开。');
      }, 35_000);
      refresh();
    });
    contents.on('did-navigate', (_event, navigatedURL) => {
      page.committed = true;
      page.state.url = navigatedURL;
      refresh();
    });
    contents.on('did-navigate-in-page', (_event, navigatedURL, isMainFrame) => {
      if (isMainFrame) {
        page.state.url = navigatedURL;
        refresh();
      }
    });
    contents.on('did-stop-loading', () => {
      clearTimeout(page.timer);
      page.state.loading = false;
      refresh();
    });
    contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
      if (isMainFrame && code !== -3)
        this.fail(page, `网页未能加载（${code}）。请检查网络或重试；不会跳过证书验证。`);
    });
    contents.on('render-process-gone', () =>
      this.fail(page, '网页进程已退出。可以重新加载，本地阅读资料不受影响。'),
    );
    contents.on('destroyed', () => {
      if (this.active === page) this.close(id);
    });
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        this.close(id);
      }
    });
    this.publish(page);
    this.load(page, url);
  }

  resize(id: string, bounds: PageBounds): void {
    if (this.active?.state.id !== id) return;
    this.active.bounds = bounds;
    this.layout(this.active);
  }
  action(id: string, action: OriginalPageAction): void {
    const page = this.active;
    if (!page || page.state.id !== id) return;
    const contents = page.view.webContents;
    switch (action) {
      case 'back':
        if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
        break;
      case 'forward':
        if (contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
        break;
      case 'reload':
        this.load(page, page.state.url);
        break;
      case 'stop':
        contents.stop();
        clearTimeout(page.timer);
        page.state.loading = false;
        if (!page.committed) page.state.error = '已停止加载，可以重试或返回阅读版。';
        this.publish(page);
        break;
      case 'open-popup':
        if (page.state.popupURL) this.load(page, originalURL(page.state.popupURL));
        break;
    }
  }
  close(id?: string): void {
    const page = this.active;
    if (!page || (id && page.state.id !== id)) return;
    this.active = null;
    clearTimeout(page.timer);
    if (!this.owner.isDestroyed()) this.owner.contentView.removeChildView(page.view);
    if (!page.view.webContents.isDestroyed())
      page.view.webContents.close({ waitForBeforeUnload: false });
    if (!this.owner.webContents.isDestroyed()) {
      this.owner.webContents.focus();
      this.owner.webContents.send('veyleaf:original-state', { ...page.state, closed: true });
    }
  }
  private load(page: ActivePage, url: string): void {
    void page.view.webContents.loadURL(originalURL(url)).catch((error: { code?: string }) => {
      if (this.active === page && error.code !== 'ERR_ABORTED' && !page.state.error)
        this.fail(page, '网页无法打开，可以重试或返回阅读版。');
    });
  }
  private fail(page: ActivePage, error: string): void {
    if (this.active !== page) return;
    clearTimeout(page.timer);
    page.state.loading = false;
    page.state.error = error;
    this.publish(page);
  }
  private layout(page: ActivePage): void {
    if (this.owner.isDestroyed()) return;
    const [width, height] = this.owner.getContentSize();
    const bounds = clipPageBounds(
      page.bounds,
      this.owner.webContents.getZoomFactor(),
      width,
      height,
    );
    page.view.setBounds(bounds);
    page.view.setVisible(
      page.committed && !page.state.error && bounds.width > 0 && bounds.height > 0,
    );
  }
  private publish(page: ActivePage): void {
    if (this.active !== page || this.owner.webContents.isDestroyed()) return;
    const history = page.view.webContents.navigationHistory;
    page.state.canGoBack = history.canGoBack();
    page.state.canGoForward = history.canGoForward();
    this.layout(page);
    this.owner.webContents.send('veyleaf:original-state', { ...page.state });
  }
  private isNavigable(url: string): boolean {
    try {
      originalURL(url);
      return true;
    } catch {
      return false;
    }
  }
}
