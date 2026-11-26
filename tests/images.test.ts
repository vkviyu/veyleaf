import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { ImageReference } from '../contracts/domain';

test('image portals stay connected through state changes and do not reload cached bytes', async () => {
  const dom = new JSDOM('<main id="root"></main>', { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    IntersectionObserver: class {
      constructor(private callback: (entries: unknown[]) => void) {}
      observe() {
        this.callback([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  });
  let calls = 0;
  Object.assign(dom.window, {
    veyleaf: {
      image: async () => {
        calls++;
        return { id: 'a'.repeat(64), mime: 'image/png', data: 'aGVsbG8=', width: 400, height: 300 };
      },
    },
  });
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { ArticleBody } = await import('../apps/desktop/renderer/src/ArticleBody');
  const root = createRoot(dom.window.document.getElementById('root')!);
  const reference: ImageReference = {
    id: 'a'.repeat(64),
    url: 'https://example.com/a.png',
    alt: 'test image',
    width: 400,
    height: 300,
    cached: true,
  };
  const props = {
    html: `<p>test</p><span data-image-id="${reference.id}"></span>`,
    articleId: 'a'.repeat(24),
    images: [reference],
    scroll: { current: null },
    onOpenLink: () => {},
  };
  try {
    await act(async () => {
      root.render(createElement(ArticleBody, { ...props, allowRemote: false }));
    });
    const image = dom.window.document.querySelector('img');
    assert.ok(image?.isConnected);
    await act(async () => {
      root.render(createElement(ArticleBody, { ...props, allowRemote: true }));
    });
    assert.equal(dom.window.document.querySelector('img'), image);
    assert.ok(image.isConnected);
    assert.equal(calls, 1);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
