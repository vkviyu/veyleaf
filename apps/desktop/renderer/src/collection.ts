import type { Article } from '../../../../contracts/domain';

export function hasArticleChanges(previous: Article[], next: Article[]): boolean {
  if (previous.length !== next.length) return true;
  const old = new Map(previous.map((article) => [article.id, article]));
  const contentFields = [
    'revision',
    'title',
    'url',
    'author',
    'publishedAt',
    'contentKind',
  ] as const;
  return next.some((article) => {
    const existing = old.get(article.id);
    return !existing || contentFields.some((field) => existing[field] !== article[field]);
  });
}

/** Recent unread articles, balanced across sources; not a daily news or heat ranking. */
export function readingSelection(articles: Article[], limit = 12): Article[] {
  const timestamp = (article: Article) =>
    Date.parse(article.publishedAt) || Date.parse(article.discoveredAt) || 0;
  const unread = articles
    .filter((article) => !article.state.read)
    .sort((a, b) => timestamp(b) - timestamp(a) || a.id.localeCompare(b.id));
  const buckets = new Map<string, Article[]>();
  for (const article of unread) {
    const bucket = buckets.get(article.sourceId) ?? [];
    bucket.push(article);
    buckets.set(article.sourceId, bucket);
  }
  const result: Article[] = [];
  while (result.length < limit) {
    let added = false;
    for (const bucket of buckets.values()) {
      const article = bucket.shift();
      if (article && result.length < limit) {
        result.push(article);
        added = true;
      }
    }
    if (!added) break;
  }
  return result;
}

export interface ReadingBatch {
  ids: string[];
  offeredIds: string[];
  restarted: boolean;
}

/** Call only on initial load or an explicit change; reading-state writes never rebuild a batch. */
export function nextReadingBatch(articles: Article[], previous?: ReadingBatch): ReadingBatch {
  const offered = new Set(previous?.offeredIds);
  let candidates = articles.filter((article) => !article.state.read && !offered.has(article.id));
  const restarted = !!previous && candidates.length === 0;
  if (restarted) {
    offered.clear();
    // Start another round without immediately offering the group still on screen.
    const current = new Set(previous.ids);
    candidates = articles.filter((article) => !article.state.read && !current.has(article.id));
  }
  const ids = readingSelection(candidates).map((article) => article.id);
  if (previous && !ids.length) return previous;
  return { ids, offeredIds: [...new Set([...offered, ...ids])], restarted };
}

export const ARTICLES_PER_PAGE = 20;

/** Pagination is list state, independent of the article open in the reader. */
export function collectionPage(total: number, requestedPage: number) {
  const count = Math.max(1, Math.ceil(total / ARTICLES_PER_PAGE));
  const index = Math.max(0, Math.min(requestedPage, count - 1));
  const start = index * ARTICLES_PER_PAGE;
  return { index, count, start, end: Math.min(start + ARTICLES_PER_PAGE, total) };
}
