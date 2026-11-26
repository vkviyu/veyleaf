import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  articleID,
  externalURL,
  layoutMode,
  readingPatch,
  searchQuery,
} from '../apps/desktop/main/validation';

test('IPC validates identifiers, updates and URL schemes', () => {
  assert.equal(layoutMode('top'), 'top');
  assert.equal(layoutMode('columns'), 'columns');
  for (const value of [null, undefined, {}, ['top'], 'other', 1])
    assert.throws(() => layoutMode(value));
  assert.throws(() => articleID('../../secret'));
  assert.throws(() => readingPatch({ sql: 'DROP TABLE' }));
  assert.throws(() => readingPatch({ saved: 'true' }));
  assert.throws(() => readingPatch({ progress: NaN, positionRevision: 'a'.repeat(64) }));
  assert.throws(() => readingPatch({ progress: 0.3 }));
  assert.throws(() => externalURL('file:///etc/passwd'));
  assert.throws(() => externalURL('javascript:alert(1)'));
  assert.throws(() => externalURL('https://user:pass@example.com'));
  assert.equal(externalURL('https://example.com/a'), 'https://example.com/a');
  assert.equal(searchQuery(' 中文 '), '中文');
  assert.deepEqual(readingPatch({ progress: 0.3, positionRevision: 'a'.repeat(64) }).progress, 0.3);
});

test('feed HTML cannot execute scripts, fetch resources or expose unsafe links', async () => {
  const dom = new JSDOM('');
  Object.assign(globalThis, { window: dom.window, DOMParser: dom.window.DOMParser });
  const { safeArticleHTML } = await import('../apps/desktop/renderer/src/content');
  const result = safeArticleHTML(
    '<script>alert(1)</script><img src="https://tracker.test/pixel" onerror="alert(1)" alt="封面"><iframe src="file:///etc/passwd"></iframe><a href="javascript:alert(1)">bad</a><a href="/good">good</a><p style="background:url(https://evil.test)">中文</p><svg onload="alert(1)"></svg>',
    'https://example.com/article',
  );
  assert.equal(result.imageCount, 1);
  assert.doesNotMatch(
    result.html,
    /<script|<iframe|<img|<svg|onerror|onload|javascript:|tracker|style=/i,
  );
  assert.match(result.html, /href="https:\/\/example.com\/good"/);
  assert.match(result.html, /中文/);
  const mapped = safeArticleHTML(
    '<p><img src="https://example.com/a.png" onload="evil()" data-veyleaf-image="forged"></p>',
    'https://example.com/',
    [
      {
        id: 'a'.repeat(64),
        url: 'https://example.com/a.png',
        alt: 'test',
        width: 600,
        height: 400,
        cached: false,
      },
    ],
  );
  assert.match(mapped.html, /data-image-id="a{64}"/);
  assert.match(mapped.html, /data-read-block=/);
  assert.doesNotMatch(mapped.html, /src=|https:|onload|forged/);
  dom.window.close();
});
