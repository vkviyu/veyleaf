import type { OriginalPageAPI } from './original-page';

export interface ReadingState {
  saved: boolean;
  read: boolean;
  progress: number;
  note: string;
  openedAt: string;
  positionRevision: string;
  anchor: ReadingAnchor | null;
}
export interface ReadingAnchor {
  blockId: string;
  textOffset: number;
  offset: number;
  quote: string;
}
export interface ImageReference {
  id: string;
  url: string;
  alt: string;
  width: number;
  height: number;
  cached: boolean;
}
export interface CachedImage {
  id: string;
  mime: 'image/jpeg' | 'image/png';
  data: string;
  width: number;
  height: number;
}
export interface Article {
  id: string;
  sourceId: string;
  title: string;
  url: string;
  author: string;
  publishedAt: string;
  discoveredAt: string;
  excerpt: string;
  contentKind: 'feed' | 'description';
  revision: string;
  characterCount: number;
  state: ReadingState;
}
export interface ArticleDetail extends Article {
  html: string;
  images?: ImageReference[];
}
export interface Source {
  id: string;
  name: string;
  description: string;
  homepage: string;
  feedUrl: string;
  shortName: string;
  format: 'rss' | 'atom';
  category: string;
  contentNote: string;
  lastAttempt: string;
  lastSuccess: string;
  error: string;
  articleCount: number;
}
export interface Snapshot {
  articles: Article[];
  sources: Source[];
  lastArticleId: string;
}
export interface ReadingPatch {
  saved?: boolean;
  read?: boolean;
  progress?: number;
  positionRevision?: string;
  note?: string;
  opened?: boolean;
  anchor?: ReadingAnchor;
}
export type LayoutMode = 'top' | 'columns';
export interface LayoutPreference {
  layout: LayoutMode;
}
export interface DesktopAPI {
  originalPage: OriginalPageAPI;
  getLayout(): Promise<LayoutPreference>;
  setLayout(layout: LayoutMode): Promise<LayoutPreference>;
  snapshot(): Promise<Snapshot>;
  article(id: string): Promise<ArticleDetail>;
  image(articleId: string, imageId: string, cacheOnly: boolean): Promise<CachedImage>;
  refresh(): Promise<Snapshot>;
  updateReading(id: string, patch: ReadingPatch): Promise<ReadingState>;
  search(query: string): Promise<Article[]>;
  openExternal(url: string): Promise<void>;
  onCloseRequested(callback: () => void): () => void;
  finishClose(): Promise<void>;
}
declare global {
  interface Window {
    veyleaf: DesktopAPI;
  }
}
