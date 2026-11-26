import type { ArticleDetail } from '../../contracts/domain';

/** Isolated fixture only; never inserted into the application's personal database. */
export function fixtureArticle(index: number, sourceId = 'fixture'): ArticleDetail {
  return {
    id: String(index).padStart(24, '0'),
    sourceId,
    title: `Fixture article ${index}`,
    url: `https://example.com/articles/${index}`,
    author: 'Fixture author',
    publishedAt: new Date(Date.UTC(2026, 8, 9) - index * 60_000).toISOString(),
    discoveredAt: '2026-09-09T00:00:00Z',
    excerpt: 'Isolated test content',
    html: '<p>Isolated test content, not application data.</p>',
    contentKind: 'feed',
    revision: 'a'.repeat(64),
    characterCount: 40,
    state: {
      saved: false,
      read: false,
      progress: 0,
      note: '',
      openedAt: '',
      positionRevision: '',
      anchor: null,
    },
  };
}
