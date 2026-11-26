import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { DesktopAPI, LayoutMode, Snapshot } from '../contracts/domain';
import { fixtureArticle } from './helpers/articles';
import { originalPageFixture } from './helpers/original-page';

test('list pages, reader navigation and reading batches have independent lifecycles', async () => {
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
  const data = Array.from({ length: 45 }, (_, i) => fixtureArticle(i));
  data.slice(0, 21).forEach((a) => (a.state.saved = true));
  const snapshot: Snapshot = {
    articles: data,
    lastArticleId: data[0].id,
    sources: [
      {
        id: 'fixture',
        name: 'Fixture source',
        shortName: 'Fixture',
        description: '',
        homepage: 'https://example.com/',
        feedUrl: 'https://example.com/feed',
        format: 'rss',
        category: 'Test',
        contentNote: 'Test only',
        lastAttempt: '2026-09-09',
        lastSuccess: '2026-09-09',
        error: '',
        articleCount: data.length,
      },
    ],
  };
  let articleLoads = 0;
  let storedLayout: LayoutMode = 'top';
  let layoutWritesFail = false;
  const api: DesktopAPI = {
    originalPage: originalPageFixture().api,
    getLayout: async () => ({ layout: storedLayout }),
    setLayout: async (layout) => {
      if (layoutWritesFail) throw new Error('layout disk failure');
      storedLayout = layout;
      return { layout };
    },
    snapshot: async () => structuredClone(snapshot),
    article: async (id) => {
      articleLoads++;
      return structuredClone(data.find((a) => a.id === id)!);
    },
    image: async () => {
      throw new Error('No fixture images');
    },
    refresh: async () => structuredClone(snapshot),
    updateReading: async (id, patch) => {
      const article = data.find((a) => a.id === id)!;
      const { opened, ...rest } = patch;
      Object.assign(article.state, rest, opened ? { openedAt: '2026-09-09T00:00:00Z' } : {});
      return structuredClone(article.state);
    },
    search: async (query) =>
      structuredClone(query === 'all' ? data : data.filter((a) => a.title === query)),
    openExternal: async () => {},
    onCloseRequested: () => () => {},
    finishClose: async () => {},
  };
  Object.assign(dom.window, { veyleaf: api });
  const { createRoot } = await import('react-dom/client');
  const { act, createElement } = await import('react');
  const { App } = await import('../apps/desktop/renderer/src/App');
  const root = createRoot(dom.window.document.getElementById('root')!);
  const doc = dom.window.document;
  const uiErrors: string[] = [];
  dom.window.addEventListener('error', (event) => uiErrors.push(event.message));
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const label = (name: string) =>
    doc.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  const textButton = (text: string) =>
    [...doc.querySelectorAll('button')].find((button) => button.textContent?.includes(text))!;
  const click = async (button: HTMLButtonElement) => {
    assert.ok(button);
    await act(async () => button.click());
  };
  const titles = () => [...doc.querySelectorAll('.article-card h2')].map((el) => el.textContent);
  const heading = () => doc.querySelector('.article-page h1');
  const pageLabel = () => doc.querySelector('.list-bottom > span')?.textContent;
  const input = async (value: string) => {
    await act(async () => {
      const element = doc.querySelector('input')!;
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(
        element,
        value,
      );
      element.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await act(async () => {
      await sleep(220);
    });
  };
  try {
    await act(async () => {
      root.render(createElement(App));
    });
    await act(async () => {
      await sleep(30);
    });
    const firstBatch = titles();
    assert.ok(doc.querySelector('.app.layout-top'));
    assert.equal(doc.querySelector<HTMLElement>('.article-list')?.hidden, true);
    await click(label('展开文章列表'));
    assert.equal(doc.querySelector<HTMLElement>('.article-list')?.hidden, false);
    await click(doc.querySelector<HTMLButtonElement>('.article-card.selected')!);
    assert.equal(
      doc.querySelector<HTMLElement>('.article-list')?.hidden,
      true,
      'selecting the current article collapses the picker',
    );
    assert.equal(firstBatch.length, 12);
    assert.ok(doc.querySelector('.collection-header')?.textContent?.includes('不限今天'));
    assert.ok(doc.querySelector('.article-card .opened-label')?.textContent?.includes('打开过'));
    assert.ok(doc.querySelector('.reader-shell')?.contains(label('下一篇文章')));
    assert.ok(!doc.querySelector('.article-list')?.contains(label('下一篇文章')));
    await click(textButton('标记为读完'));
    assert.deepEqual(titles(), firstBatch, 'finishing an article must not reshuffle the batch');

    await click(textButton('全部文章'));
    assert.equal(titles().length, 20);
    assert.ok(titles().includes(data[19].title), 'all articles includes never-opened content');
    assert.equal(pageLabel(), '1 / 3 页');
    const readerHeading = heading();
    const loadsBeforePaging = articleLoads;
    await click(label('阅读笔记'));
    const textarea = doc.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        textarea,
        'Draft stays while paging',
      );
      textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    const scroll = doc.querySelector<HTMLDivElement>('.reader-scroll')!;
    // JSDOM has no layout engine or native scroll events. Supply a stable block
    // geometry and a real scroll event so the reader captures a non-start anchor.
    Object.defineProperties(scroll, {
      scrollHeight: { configurable: true, value: 2000 },
      clientHeight: { configurable: true, value: 400 },
    });
    dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
    for (const block of scroll.querySelectorAll<HTMLElement>('[data-read-block]'))
      block.getBoundingClientRect = () =>
        new dom.window.DOMRect(0, 200 - scroll.scrollTop, 600, 60);
    await act(async () => {
      await sleep(30);
    });
    await act(async () => {
      scroll.scrollTop = 137;
      scroll.dispatchEvent(new dom.window.Event('scroll'));
    });
    await click(label('下一页'));
    assert.equal(pageLabel(), '2 / 3 页');
    assert.equal(titles()[0], data[20].title);
    assert.equal(heading(), readerHeading, 'paging must preserve reader DOM, not just its title');
    assert.equal(articleLoads, loadsBeforePaging, 'paging must not reload the reader');
    assert.equal(doc.querySelector('textarea'), textarea);
    assert.equal(textarea.value, 'Draft stays while paging');
    assert.equal(scroll.scrollTop, 137);
    await click(label('三栏浏览'));
    assert.equal(storedLayout, 'columns');
    assert.ok(doc.querySelector('.app.layout-columns'));
    assert.equal(pageLabel(), '2 / 3 页');
    assert.equal(heading(), readerHeading);
    assert.equal(articleLoads, loadsBeforePaging);
    assert.equal(doc.querySelector('textarea'), textarea);
    assert.equal(textarea.value, 'Draft stays while paging');
    assert.equal(scroll.scrollTop, 137);
    layoutWritesFail = true;
    await click(label('顶部阅读'));
    assert.ok(
      doc.querySelector('.app.layout-columns'),
      'failed preference save restores the previous layout',
    );
    assert.match(doc.querySelector('[role="alert"]')?.textContent ?? '', /布局未能保存/);
    layoutWritesFail = false;
    await click(label('关闭提示'));
    await click(label('顶部阅读'));
    assert.equal(storedLayout, 'top');
    assert.equal(heading(), readerHeading);
    assert.equal(articleLoads, loadsBeforePaging);
    assert.equal(doc.querySelector('textarea'), textarea);
    assert.equal(scroll.scrollTop, 137);
    await click(label('收起文章列表'));
    await click(label('展开文章列表'));
    assert.equal(pageLabel(), '2 / 3 页', 'collapsing preserves the list page');
    await click(label('下一页'));
    assert.equal(titles().length, 5);
    assert.equal(label('下一页').disabled, true);
    await click(label('下一篇文章'));
    assert.equal(
      heading()?.textContent,
      data[1].title,
      'article next follows the collection, not visible page',
    );
    assert.equal(pageLabel(), '1 / 3 页', 'explicit article movement reveals its list page');
    assert.equal(data[0].state.note, 'Draft stays while paging');

    await click([...doc.querySelectorAll<HTMLButtonElement>('.article-card')][19]);
    assert.equal(
      doc.querySelector<HTMLElement>('.article-list')?.hidden,
      true,
      'a successful new selection collapses the picker',
    );
    await click(label('下一篇文章'));
    assert.equal(heading()?.textContent, data[20].title);
    assert.equal(pageLabel(), '2 / 3 页');
    await click(label('专注阅读'));
    assert.ok(doc.querySelector('.app.focused .reader-shell')?.contains(label('下一篇文章')));
    await click(label('退出专注阅读'));

    await click(textButton('我的收藏'));
    assert.equal(pageLabel(), '1 / 2 页');
    await click(label('下一页'));
    assert.equal(titles().length, 1);
    await click(label('取消收藏'));
    assert.equal(pageLabel(), '1 / 1 页', 'removing the last item clamps the page');
    assert.equal(
      heading()?.textContent,
      data[20].title,
      'removing from the collection leaves the reader open',
    );
    assert.equal(label('下一篇文章').disabled, true);
    assert.equal(label('上一篇文章').disabled, true);
    await act(async () => {
      dom.window.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key: 'j', bubbles: true }),
      );
    });
    assert.equal(
      heading()?.textContent,
      data[20].title,
      'J cannot jump to an arbitrary first item outside the collection',
    );

    await click(textButton('全部文章'));
    await click(label('下一页'));
    await input('all');
    assert.equal(pageLabel(), '1 / 3 页', 'search resets list pagination');
    await click(label('下一页'));
    await input('Fixture article 44');
    assert.equal(pageLabel(), '1 / 1 页');
    assert.deepEqual(titles(), [data[44].title]);
    await click(label('三栏浏览'));
    await click(label('顶部阅读'));
    assert.deepEqual(titles(), [data[44].title], 'layout retains search results and query');
    await input('no match');
    assert.equal(pageLabel(), '0 篇');
    assert.equal(label('下一页').disabled, true);
    assert.equal(label('上一篇文章').disabled, true);
    await click(label('选择订阅来源'));
    assert.equal(doc.querySelector<HTMLElement>('.source-nav')?.hidden, false);
    await click(textButton('Fixture source'));
    assert.equal(doc.querySelector<HTMLElement>('.source-nav')?.hidden, true);
    assert.equal(doc.querySelector<HTMLElement>('.article-list')?.hidden, false);
    assert.equal(pageLabel(), '1 / 3 页');

    await click(textButton('此刻悦读'));
    assert.deepEqual(titles(), firstBatch, 'leaving and returning keeps the batch');
    await click(label('三栏浏览'));
    await click(label('顶部阅读'));
    assert.deepEqual(titles(), firstBatch, 'layout must not reshuffle the reading batch');
    const selectedBeforeBatch = heading();
    await click(textButton('换一组'));
    const secondBatch = titles();
    assert.ok(secondBatch.every((title) => !firstBatch.includes(title)));
    assert.equal(
      heading(),
      selectedBeforeBatch,
      'changing a batch does not change the open article',
    );
    const newArticle = fixtureArticle(-1);
    newArticle.id = 'f'.repeat(24);
    data.unshift(newArticle);
    await click(textButton('检查来源更新'));
    assert.deepEqual(titles(), secondBatch, 'background refresh does not change the batch');
    await click(textButton('有新的订阅内容'));
    assert.deepEqual(
      titles(),
      secondBatch,
      'applying new content still preserves batch membership',
    );
    await click(textButton('换一组'));
    assert.ok(
      titles().includes(newArticle.title),
      'explicit next batch can include newly applied content',
    );
    assert.ok(!titles().includes(firstBatch[0]), 'finished content is not offered again');
    await click(textButton('来源'));
    await act(async () => {
      dom.window.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }),
      );
    });
    assert.equal(
      doc.activeElement,
      doc.querySelector('input'),
      'Cmd+K from sources must focus the newly mounted search input',
    );
    assert.equal(doc.querySelector<HTMLElement>('.article-list')?.hidden, false);
    assert.deepEqual(uiErrors, [], 'UI event handlers must not throw');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
