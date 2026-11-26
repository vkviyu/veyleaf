import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type {
  ArticleDetail,
  DesktopAPI,
  LayoutMode,
  ReadingPatch,
  Snapshot,
} from '../contracts/domain';
import { originalPageFixture } from './helpers/original-page';

test('reader UI opens cached content, saves notes and waits before navigation/close', async () => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: 'http://localhost/',
    pretendToBeVisual: true,
  });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    DOMParser: dom.window.DOMParser,
    HTMLElement: dom.window.HTMLElement,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const data: ArticleDetail[] = ['a', 'b'].map((letter, i) => ({
    id: letter.repeat(24),
    sourceId: 'ruanyf',
    title: `Component test ${i + 1}`,
    url: 'https://example.com/',
    author: 'test',
    publishedAt: '2026-09-01T00:00:00Z',
    discoveredAt: '2026-09-02T00:00:00Z',
    excerpt: '单元测试专用内容',
    html: '<p>单元测试专用内容，并非应用主数据。</p>',
    contentKind: 'feed',
    revision: letter.repeat(64),
    characterCount: 20,
    state: {
      saved: false,
      read: false,
      progress: 0,
      note: '',
      openedAt: '',
      positionRevision: '',
      anchor: null,
    },
  }));
  const snapshot: Snapshot = { articles: data, sources: [], lastArticleId: data[0].id };
  let closeRequested = () => {};
  let closed = false;
  let writesFail = false;
  let storedLayout: LayoutMode = 'columns';
  let preferenceSave = Promise.resolve();
  const original = originalPageFixture();
  const externalLinks: string[] = [];
  const api: DesktopAPI = {
    originalPage: original.api,
    getLayout: async () => ({ layout: storedLayout }),
    setLayout: async (layout) => {
      await preferenceSave;
      storedLayout = layout;
      return { layout };
    },
    snapshot: async () => structuredClone(snapshot),
    article: async (id) => structuredClone(data.find((a) => a.id === id)!),
    image: async () => {
      throw new Error('no images in component fixture');
    },
    refresh: async () => structuredClone(snapshot),
    updateReading: async (id: string, patch: ReadingPatch) => {
      if (writesFail) throw new Error('simulated write failure');
      const a = data.find((a) => a.id === id)!;
      const { opened, ...rest } = patch;
      Object.assign(a.state, rest, opened ? { openedAt: new Date().toISOString() } : {});
      return structuredClone(a.state);
    },
    search: async (query) =>
      structuredClone(data.filter((a) => a.title.includes(query) || a.state.note.includes(query))),
    openExternal: async (url) => {
      externalLinks.push(url);
    },
    onCloseRequested: (callback) => {
      closeRequested = callback;
      return () => {};
    },
    finishClose: async () => {
      closed = true;
    },
  };
  Object.assign(dom.window, { veyleaf: api });
  const { createRoot } = await import('react-dom/client');
  const { act, createElement } = await import('react');
  const { App } = await import('../apps/desktop/renderer/src/App');
  const root = createRoot(dom.window.document.getElementById('root')!);
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const button = (label: string) =>
    dom.window.document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  try {
    await act(async () => {
      root.render(createElement(App));
      await sleep(20);
    });
    await act(async () => {
      await sleep(30);
    });
    assert.equal(dom.window.document.querySelector('.article-page h1')?.textContent, data[0].title);
    assert.ok(
      dom.window.document.querySelector('.app.layout-columns'),
      'startup restores the persisted mode',
    );
    await act(async () => button('收藏文章').click());
    assert.equal(data[0].state.saved, true);
    await act(async () => button('阅读笔记').click());
    const textarea = dom.window.document.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        textarea,
        '阅读界面保存验证',
      );
      textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await act(async () => {
      await sleep(750);
    });
    assert.equal(data[0].state.note, '阅读界面保存验证');
    writesFail = true;
    await act(async () => button('查看网页原文').click());
    assert.equal(original.opened.length, 0, 'failed note save must not open a website');
    await act(async () => button('下一篇文章').click());
    assert.equal(
      dom.window.document.querySelector('.article-page h1')?.textContent,
      data[0].title,
      'failed save must keep the current reader',
    );
    assert.match(
      dom.window.document.querySelector('[role="alert"]')?.textContent ?? '',
      /simulated write failure/,
    );
    writesFail = false;
    const readerDOM = dom.window.document.querySelector('.article-page');
    await act(async () => button('查看网页原文').click());
    assert.equal(original.opened.length, 1);
    assert.equal(original.opened[0].url, data[0].url);
    assert.ok(dom.window.document.querySelector('[aria-label="网页原文"]'));
    assert.deepEqual(externalLinks, [], 'opening the original must not launch an external browser');
    await act(async () =>
      original.emit({
        id: original.opened[0].id,
        url: 'https://example.org/redirected',
        loading: false,
        error: '',
        notice: '',
        popupURL: '',
        canGoBack: true,
        canGoForward: false,
        closed: false,
      }),
    );
    assert.equal(button('网页后退').disabled, false);
    await act(async () => button('网页后退').click());
    assert.deepEqual(original.actions, ['back']);
    await act(async () => button('在外部浏览器打开当前网页').click());
    assert.deepEqual(
      externalLinks,
      ['https://example.org/redirected'],
      'the explicit fallback uses the current webpage URL',
    );
    assert.ok(
      dom.window.document.querySelector('.reader-local[inert]'),
      'covered reading controls must not remain keyboard accessible',
    );
    const webpageDOM = dom.window.document.querySelector('.original-host');
    await act(async () => button('顶部阅读').click());
    await act(async () => button('展开文章列表').click());
    await act(async () => button('收起文章列表').click());
    await act(async () => button('三栏浏览').click());
    assert.equal(dom.window.document.querySelector('.original-host'), webpageDOM);
    assert.equal(dom.window.document.querySelector('.article-page'), readerDOM);
    assert.equal(dom.window.document.querySelector('textarea'), textarea);
    assert.equal(
      original.opened.length,
      1,
      'layout must not recreate or reload the native website',
    );
    assert.deepEqual(original.closed, []);
    assert.deepEqual(original.actions, ['back'], 'layout must not invoke webpage reload');
    await act(async () => {
      const back = [...dom.window.document.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('返回阅读版'),
      )!;
      back.click();
    });
    assert.equal(
      dom.window.document.querySelector('.article-page'),
      readerDOM,
      'returning must not replace the reader DOM',
    );
    assert.equal(dom.window.document.querySelector('textarea'), textarea);
    assert.equal(textarea.value, '阅读界面保存验证');
    assert.deepEqual(original.closed, [original.opened[0].id]);
    assert.equal(original.listeners.size, 0, 'returning removes the native-state subscription');
    assert.equal(dom.window.document.querySelector('.reader-local[inert]'), null);
    await act(async () => button('下一篇文章').click());
    assert.equal(dom.window.document.querySelector('.article-page h1')?.textContent, data[1].title);
    await act(async () => button('专注阅读').click());
    assert.ok(dom.window.document.querySelector('.app.focused'));
    let finishPreferenceSave = () => {};
    preferenceSave = new Promise<void>((resolve) => {
      finishPreferenceSave = resolve;
    });
    await act(async () => button('顶部阅读').click());
    assert.equal(button('三栏浏览').disabled, true, 'concurrent writes are prevented');
    await act(async () => closeRequested());
    assert.equal(closed, false, 'close must wait for an in-flight layout preference save');
    await act(async () => {
      finishPreferenceSave();
    });
    assert.equal(closed, true);
    assert.equal(storedLayout, 'top');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
