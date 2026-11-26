import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectionPage,
  hasArticleChanges,
  nextReadingBatch,
  readingSelection,
} from '../apps/desktop/renderer/src/collection';
import { fixtureArticle } from './helpers/articles';

test('selection is finite, balanced, deterministic and does not mutate cache order', () => {
  const items = Array.from({ length: 20 }, (_, i) => fixtureArticle(i, i < 16 ? 'a' : 'b'));
  const before = items.map((a) => a.id);
  const selected = readingSelection(items);
  assert.equal(selected.length, 12);
  assert.deepEqual(
    selected.slice(0, 4).map((a) => a.sourceId),
    ['a', 'b', 'a', 'b'],
  );
  assert.deepEqual(
    items.map((a) => a.id),
    before,
  );
  assert.deepEqual(readingSelection(items), selected);
  const changed = items.map((a) => ({ ...a }));
  changed[0].title = 'Updated metadata without changing the body';
  assert.equal(hasArticleChanges(items, changed), true);
  assert.equal(hasArticleChanges(items, items), false);
});

test('high-frequency feeds do not crowd out the expanded source catalog', () => {
  const articles = [
    ...Array.from({ length: 100 }, (_, i) => fixtureArticle(i, 'fast')),
    ...Array.from({ length: 8 }, (_, i) => fixtureArticle(i + 100, `slow-${i}`)),
  ];
  const selection = readingSelection(articles);
  assert.equal(selection.length, 12);
  assert.equal(new Set(selection.slice(0, 9).map((article) => article.sourceId)).size, 9);
});

test('selection excludes explicitly finished articles, not merely opened ones, and orders by recency', () => {
  const articles = Array.from({ length: 5 }, (_, i) => fixtureArticle(i));
  articles[0].state.read = true;
  articles[1].state.openedAt = '2026-09-09T00:00:00Z';
  articles[3].discoveredAt = '2026-09-08T00:00:00Z';
  articles[3].publishedAt = '';
  assert.deepEqual(
    readingSelection([...articles].reverse()).map((a) => a.id),
    [1, 2, 4, 3].map((i) => articles[i].id),
  );
  assert.equal(readingSelection([]).length, 0);
  articles.forEach((a) => (a.state.read = true));
  assert.equal(readingSelection(articles).length, 0);
});

test('explicit batches exhaust unseen candidates before cycling, with no immediate repeats or padding', () => {
  const articles = Array.from({ length: 29 }, (_, i) => fixtureArticle(i, i % 2 ? 'a' : 'b'));
  const first = nextReadingBatch(articles);
  const second = nextReadingBatch(articles, first);
  const third = nextReadingBatch(articles, second);
  assert.equal(first.ids.length, 12);
  assert.equal(second.ids.length, 12);
  assert.equal(third.ids.length, 5);
  assert.equal(new Set([...first.ids, ...second.ids, ...third.ids]).size, 29);
  articles.find((a) => a.id === first.ids[0])!.state.read = true;
  const fourth = nextReadingBatch(articles, third);
  assert.equal(fourth.restarted, true);
  assert.ok(fourth.ids.every((id) => !third.ids.includes(id) && id !== first.ids[0]));
  assert.equal(first.ids.length, 12, 'read state must not mutate frozen batch IDs');
  const tiny = articles.slice(-2);
  const only = nextReadingBatch(tiny);
  assert.equal(nextReadingBatch(tiny, only), only, 'no other unread content: keep current group');
  tiny.forEach((a) => (a.state.read = true));
  assert.deepEqual(nextReadingBatch(tiny).ids, []);
});

test('list pagination is finite and clamps empty, shrinking and out-of-range collections', () => {
  assert.deepEqual(collectionPage(0, 9), { index: 0, count: 1, start: 0, end: 0 });
  assert.deepEqual(collectionPage(20, 1), { index: 0, count: 1, start: 0, end: 20 });
  assert.deepEqual(collectionPage(41, 2), { index: 2, count: 3, start: 40, end: 41 });
  assert.deepEqual(collectionPage(19, 2), { index: 0, count: 1, start: 0, end: 19 });
  assert.equal(collectionPage(41, -1).index, 0);
});
