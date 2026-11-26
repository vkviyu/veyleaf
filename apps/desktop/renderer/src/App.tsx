import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  BookOpen,
  Bookmark,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Library,
  RefreshCw,
  Rss,
  Search,
  Sparkle,
  X,
} from 'lucide-react';
import type { Article, ReadingState, Snapshot } from '../../../../contracts/domain';
import { Reader, type ReaderHandle } from './Reader';
import { Sources } from './Sources';
import {
  ARTICLES_PER_PAGE,
  collectionPage,
  hasArticleChanges,
  nextReadingBatch,
  type ReadingBatch,
} from './collection';
import { ListPagination, ReaderNavigation } from './CollectionNavigation';
import { LayoutSwitch } from './LayoutSwitch';
import { useReadingLayout } from './use-reading-layout';

type Page = 'selection' | 'library' | 'saved' | 'sources' | `source:${string}`;
const initial: Snapshot = { articles: [], sources: [], lastArticleId: '' };

export function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>(initial);
  const [pending, setPending] = useState<Snapshot | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [page, setPage] = useState<Page>('selection');
  const [listPage, setListPage] = useState(0);
  const [batch, setBatch] = useState<ReadingBatch>(() => nextReadingBatch([]));
  const [ready, setReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Article[]>([]);
  const [searching, setSearching] = useState(false);
  const [focused, setFocused] = useState(false);
  const [readerEpoch, setReaderEpoch] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [searchRequest, setSearchRequest] = useState(0);
  const reader = useRef<ReaderHandle>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const listScroll = useRef<HTMLDivElement>(null);
  const navigation = useRef(false);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const report = (value: unknown) =>
    setError(
      value instanceof Error
        ? value.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
        : String(value),
    );
  const layout = useReadingLayout(report);
  const topLayout = layout.mode === 'top';
  const pickerVisible = !topLayout || pickerOpen || !selectedId;

  async function refresh() {
    setRefreshing(true);
    setError('');
    try {
      const fresh = await window.veyleaf.refresh();
      if (!snapshotRef.current.articles.length) {
        setSnapshot(fresh);
        setBatch(nextReadingBatch(fresh.articles));
        setSelectedId(fresh.lastArticleId || fresh.articles[0]?.id || '');
      } else {
        setSnapshot((old) => ({ ...old, sources: fresh.sources }));
        const changed = hasArticleChanges(snapshotRef.current.articles, fresh.articles);
        if (changed) setPending(fresh);
      }
      const failures = fresh.sources.filter((source) => source.error);
      if (failures.length)
        setError(
          `${failures.map((s) => s.name).join('、')}更新失败；已缓存内容仍可阅读。可在「来源」查看详情。`,
        );
    } catch (value) {
      report(value);
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (!window.veyleaf) {
      setError('请通过 npm start 或 npm run dev 打开 Electron。普通浏览器没有本地数据访问权限。');
      setReady(true);
      return;
    }
    Promise.all([window.veyleaf.snapshot(), layout.restore().catch(report)])
      .then(([value]) => {
        snapshotRef.current = value;
        setSnapshot(value);
        setBatch(nextReadingBatch(value.articles));
        setSelectedId(value.lastArticleId || value.articles[0]?.id || '');
        setReady(true);
        if (!value.articles.length && value.sources.every((source) => !source.lastAttempt))
          void refresh();
      })
      .catch((value) => {
        report(value);
        setReady(true);
      });
  }, []);

  useEffect(
    () =>
      window.veyleaf?.onCloseRequested(() => {
        if (navigation.current) return;
        navigation.current = true;
        void (async () => {
          try {
            if (!reader.current || (await reader.current.flush())) {
              await layout.flush();
              await window.veyleaf.finishClose();
            }
          } catch (value) {
            report(value);
          } finally {
            navigation.current = false;
          }
        })();
      }),
    [],
  );

  useEffect(() => {
    if (!query.trim()) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = setTimeout(() => {
      window.veyleaf
        .search(query)
        .then((articles) => {
          if (active) setSearchResults(articles);
        })
        .catch((value) => {
          if (active) report(value);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const sourceNames = new Map(snapshot.sources.map((source) => [source.id, source.name]));
  const selected =
    snapshot.articles.find((article) => article.id === selectedId) ??
    searchResults.find((article) => article.id === selectedId);
  const byId = new Map(snapshot.articles.map((article) => [article.id, article]));
  const batchArticles = batch.ids.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []));
  const canChangeBatch = snapshot.articles.some(
    (article) => !article.state.read && !batch.ids.includes(article.id),
  );
  const articles = query.trim()
    ? searchResults
    : page === 'selection'
      ? batchArticles
      : page === 'saved'
        ? snapshot.articles.filter((a) => a.state.saved)
        : page.startsWith('source:')
          ? snapshot.articles.filter((a) => a.sourceId === page.slice(7))
          : snapshot.articles;
  const selectedIndex = articles.findIndex((a) => a.id === selectedId);
  const pagination = collectionPage(articles.length, listPage);
  const visibleArticles = articles.slice(pagination.start, pagination.end);
  const context = query.trim()
    ? '搜索结果'
    : page === 'selection'
      ? '此刻悦读'
      : page === 'saved'
        ? '我的收藏'
        : page.startsWith('source:')
          ? (sourceNames.get(page.slice(7)) ?? '当前来源')
          : '全部文章';

  useEffect(() => {
    setListPage(pagination.index);
  }, [pagination.index]);
  useEffect(() => {
    if (listScroll.current) listScroll.current.scrollTop = 0;
  }, [page, query, pagination.index, batch]);
  const title = query.trim()
    ? '寻找一段回响'
    : page === 'selection'
      ? '留一点时间，给阅读。'
      : page === 'saved'
        ? '值得留下的。'
        : page.startsWith('source:')
          ? sourceNames.get(page.slice(7))
          : '全部文章。';

  async function select(id: string) {
    if (navigation.current) return;
    if (id === selectedId) {
      setPickerOpen(false);
      return;
    }
    navigation.current = true;
    try {
      if (!reader.current || (await reader.current.flush())) {
        setSelectedId(id);
        setPickerOpen(false);
        const index = articles.findIndex((article) => article.id === id);
        if (index >= 0) setListPage(Math.floor(index / ARTICLES_PER_PAGE));
      }
    } finally {
      navigation.current = false;
    }
  }
  function moveArticle(offset: -1 | 1) {
    if (selectedIndex < 0) return;
    const next = articles[selectedIndex + offset];
    if (next) void select(next.id);
  }
  function changeQuery(value: string) {
    setPickerOpen(true);
    setSourcesOpen(false);
    setQuery(value);
    setSearchResults([]);
    setSearching(!!value.trim());
    setListPage(0);
  }
  async function navigate(next: Page) {
    if (navigation.current) return;
    navigation.current = true;
    try {
      if (page !== 'sources' && reader.current && !(await reader.current.flush())) return;
      setPage(next);
      setQuery('');
      setListPage(0);
      setFocused(false);
      setSourcesOpen(false);
      setPickerOpen(true);
    } finally {
      navigation.current = false;
    }
  }
  function updateState(id: string, state: ReadingState) {
    setSnapshot((old) => ({
      ...old,
      articles: old.articles.map((a) => (a.id === id ? { ...a, state } : a)),
    }));
    setSearchResults((old) => old.map((a) => (a.id === id ? { ...a, state } : a)));
  }
  async function applyPending() {
    if (!pending || (reader.current && !(await reader.current.flush()))) return;
    // Re-read current local state so background content changes cannot roll back
    // a bookmark/note written while the "new content" notice was visible.
    try {
      setSnapshot(await window.veyleaf.snapshot());
      setPending(null);
      setReaderEpoch((value) => value + 1);
    } catch (value) {
      report(value);
    }
  }

  useEffect(() => {
    if (searchRequest) searchInput.current?.focus();
  }, [searchRequest]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault();
        setFocused(false);
        if (page === 'sources') setPage('library');
        setPickerOpen(true);
        setSourcesOpen(false);
        setSearchRequest((value) => value + 1);
        return;
      }
      if (
        (event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,[contenteditable]')) ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key === 'f') setFocused((value) => !value);
      if (event.key === 'Escape') setFocused(false);
      if (event.key === 'j') moveArticle(1);
      if (event.key === 'k') moveArticle(-1);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  return (
    <div className={`app layout-${layout.mode} ${focused ? 'focused' : ''}`}>
      <div className="titlebar">
        <span>
          VEYLEAF <span className="titlebar-separator">/</span> YOUR QUIET CORNER
        </span>
        <div className="titlebar-actions">
          <LayoutSwitch
            mode={layout.mode}
            disabled={!ready || layout.saving}
            onChange={layout.change}
          />
          <span className="local-label">
            <span /> 本地个人空间
          </span>
        </div>
      </div>
      <div className="workspace">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark">
              v<span>✳</span>
            </span>
            <span>
              Veyleaf<span className="brand-caption">A little less. A little deeper.</span>
            </span>
          </div>
          <nav aria-label="主导航">
            <button
              className={page === 'selection' ? 'nav-item selected' : 'nav-item'}
              onClick={() => void navigate('selection')}
            >
              <BookOpen size={18} />
              此刻悦读<span className="nav-spark">✳</span>
            </button>
            <button
              className={page === 'library' ? 'nav-item selected' : 'nav-item'}
              onClick={() => void navigate('library')}
            >
              <Library size={18} />
              全部文章
              <span className="nav-count">{snapshot.articles.length || ''}</span>
            </button>
            <button
              className={page === 'saved' ? 'nav-item selected' : 'nav-item'}
              onClick={() => void navigate('saved')}
            >
              <Bookmark size={18} />
              我的收藏
              <span className="nav-count">
                {snapshot.articles.filter((a) => a.state.saved).length || ''}
              </span>
            </button>
            <button
              className={page === 'sources' ? 'nav-item selected' : 'nav-item'}
              onClick={() => void navigate('sources')}
            >
              <Rss size={18} />
              来源
            </button>
          </nav>
          <button
            className="source-picker-toggle"
            aria-label="选择订阅来源"
            aria-expanded={sourcesOpen}
            aria-controls="subscription-sources"
            onClick={() => {
              setSourcesOpen((value) => !value);
              setPickerOpen(false);
            }}
          >
            订阅来源 <ChevronDown size={13} />
          </button>
          <div className="sidebar-label">来自真实的声音 · {snapshot.sources.length}</div>
          <div
            className="source-nav"
            id="subscription-sources"
            hidden={topLayout && !sourcesOpen}
            role="navigation"
            aria-label="订阅来源，可滚动浏览"
          >
            {snapshot.sources.map((source) => (
              <button
                key={source.id}
                className={`source-nav-item ${page === `source:${source.id}` ? 'selected' : ''}`}
                onClick={() => void navigate(`source:${source.id}`)}
              >
                <span className={`source-dot ${source.id}`} />
                <span className="source-nav-name">{source.name}</span>
                <span className="source-nav-count">{source.articleCount || '—'}</span>
                {source.error && <CircleAlert size={12} />}
              </button>
            ))}
          </div>
          <div className="sidebar-bottom">
            <div className="sidebar-note">
              <span>✳</span>
              <p>
                世界很大，
                <br />
                不必一次读完。
              </p>
            </div>
            <button
              className="refresh-button"
              disabled={refreshing || !ready}
              onClick={() => void refresh()}
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
              {refreshing ? '正在检查来源…' : '检查来源更新'}
            </button>
            <small>私人阅读原型 · 不上传个人资料</small>
          </div>
        </aside>
        <main className="main">
          {error && (
            <div className="error-banner" role="alert">
              <CircleAlert size={16} />
              <span>{error}</span>
              <button aria-label="关闭提示" className="icon-button" onClick={() => setError('')}>
                <X size={15} />
              </button>
            </div>
          )}
          {page === 'sources' ? (
            <Sources sources={snapshot.sources} onError={report} />
          ) : (
            <>
              <header className="collection-header">
                <div className="collection-intro">
                  <div className="eyebrow">
                    {page === 'selection' && !query.trim()
                      ? 'A SMALL PAUSE, A DEEPER READ'
                      : 'YOUR PERSONAL READING SPACE'}
                  </div>
                  <h1>{title}</h1>
                  <p>
                    {query.trim()
                      ? '搜索本机缓存的标题、正文和笔记 · 最多 500 条'
                      : page === 'selection'
                        ? '从近期未读中，按来源选一小组。不限今天，读完也不自动换组。'
                        : `${articles.length} 篇${page === 'saved' ? '主动收藏的' : '已缓存的'}文章，保留阅读的来路。`}
                  </p>
                </div>
                <div className="reading-context">
                  <button
                    className="picker-toggle"
                    aria-label={pickerVisible ? '收起文章列表' : '展开文章列表'}
                    aria-expanded={pickerVisible}
                    aria-controls="article-picker"
                    disabled={!selectedId}
                    onClick={() => {
                      setPickerOpen(!pickerVisible);
                      setSourcesOpen(false);
                    }}
                  >
                    <span>{context}</span>
                    <span className="picker-count">{articles.length} 篇</span>
                    {pickerVisible ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                  <span className="current-reading" title={selected?.title}>
                    {pickerVisible ? '选一篇，慢慢读。' : selected?.title || '选择一篇文章'}
                  </span>
                </div>
                <label className="search-box">
                  <Search size={16} />
                  <input
                    ref={searchInput}
                    aria-label="搜索本机文章和笔记"
                    placeholder="找一篇文章…"
                    value={query}
                    maxLength={100}
                    onFocus={() => {
                      setPickerOpen(true);
                      setSourcesOpen(false);
                    }}
                    onChange={(event) => changeQuery(event.target.value)}
                  />
                  <kbd>⌘ K</kbd>
                </label>
              </header>
              {pending && (
                <button className="new-content" onClick={() => void applyPending()}>
                  <ArrowDownToLine size={14} /> 有新的订阅内容，点击更新列表{' '}
                  <ArrowRight size={14} />
                </button>
              )}
              <div className="reading-layout">
                <section
                  className="article-list"
                  id="article-picker"
                  aria-label="文章列表"
                  hidden={!pickerVisible}
                >
                  <div className="list-heading">
                    <span>
                      {query.trim()
                        ? '搜索结果'
                        : page === 'selection'
                          ? '这一刻，读这些'
                          : '已缓存文章'}
                    </span>
                    <div className="list-heading-actions">
                      <span>{searching ? '查找中…' : `${articles.length} 篇`}</span>
                      {page === 'selection' && !query.trim() && (
                        <button
                          className="text-button"
                          disabled={!canChangeBatch}
                          title={
                            canChangeBatch
                              ? '换一组未读文章，不切换正在阅读的文章'
                              : '暂时没有本组之外的未读文章'
                          }
                          onClick={() => {
                            setBatch(nextReadingBatch(snapshot.articles, batch));
                            setListPage(0);
                          }}
                        >
                          <RefreshCw size={12} /> 换一组
                        </button>
                      )}
                    </div>
                  </div>
                  {page === 'selection' && !query.trim() && batch.restarted && (
                    <p className="batch-notice" role="status">
                      未读内容已轮过一遍，从仍未读的文章重新选取。
                    </p>
                  )}
                  <div className="list-scroll" ref={listScroll}>
                    {visibleArticles.map((article, index) => (
                      <button
                        key={article.id}
                        className={`article-card ${selectedId === article.id ? 'selected' : ''}`}
                        onClick={() => void select(article.id)}
                        aria-current={selectedId === article.id ? 'true' : undefined}
                      >
                        <div className="card-meta">
                          <span className={`source-dot ${article.sourceId}`} />
                          {sourceNames.get(article.sourceId)}
                          <span className="card-number">
                            {String(pagination.start + index + 1).padStart(2, '0')}
                          </span>
                        </div>
                        <h2>{article.title}</h2>
                        <p>{article.excerpt}</p>
                        <div className="card-footer">
                          <span>
                            {article.publishedAt
                              ? new Date(article.publishedAt).toLocaleDateString('zh-CN', {
                                  month: 'numeric',
                                  day: 'numeric',
                                })
                              : '时间未知'}
                            <span className="meta-separator">·</span>
                            {Math.max(1, Math.ceil(article.characterCount / 500))} 分钟
                          </span>
                          <span>
                            {article.state.saved && <Bookmark size={12} fill="currentColor" />}
                            {article.state.read ? (
                              <CheckCheck size={14} />
                            ) : article.state.openedAt ? (
                              <span className="opened-label">打开过</span>
                            ) : (
                              <span className="unread-dot" />
                            )}
                          </span>
                        </div>
                      </button>
                    ))}
                    {!articles.length && (
                      <div className="empty-list">
                        <Sparkle size={25} />
                        <h3>
                          {refreshing
                            ? '真实的内容，正在路上。'
                            : searching
                              ? '正在本机寻找…'
                              : query.trim()
                                ? '暂时没有找到'
                                : page === 'saved'
                                  ? '为喜欢的文章留个位置'
                                  : page === 'selection' && snapshot.articles.length
                                    ? '暂时没有未读内容'
                                    : '从一次订阅开始'}
                        </h3>
                        <p>
                          {refreshing
                            ? '首次获取可能需要半分钟。'
                            : searching
                              ? '稍等片刻。'
                              : query.trim()
                                ? '试试一个中文短词，或笔记中的句子。'
                                : page === 'saved'
                                  ? '点击阅读器右上角的收藏按钮。'
                                  : page === 'selection' && snapshot.articles.length
                                    ? '可以去「全部文章」重读，或检查来源更新。'
                                    : '点击「检查来源更新」。'}
                        </p>
                      </div>
                    )}
                    {articles.length > 0 && (
                      <div className="list-end">
                        —{' '}
                        {page === 'selection' && !query.trim()
                          ? '这一组就到这里'
                          : pagination.index < pagination.count - 1
                            ? '本页就到这里'
                            : '已到列表末尾'}{' '}
                        —
                      </div>
                    )}
                  </div>
                  <ListPagination
                    total={articles.length}
                    page={pagination.index}
                    onPage={setListPage}
                  />
                </section>
                {selectedId ? (
                  <Reader
                    key={`${selectedId}:${readerEpoch}`}
                    ref={reader}
                    id={selectedId}
                    source={snapshot.sources.find((s) => s.id === selected?.sourceId)}
                    focused={focused}
                    layout={`${layout.mode}:${pickerVisible}:${sourcesOpen}`}
                    onFocus={() => setFocused((v) => !v)}
                    onState={updateState}
                    onError={report}
                    articleNavigation={
                      <ReaderNavigation
                        index={selectedIndex}
                        total={articles.length}
                        context={context}
                        onMove={moveArticle}
                      />
                    }
                  />
                ) : (
                  <div className="reader-empty">
                    <div className="empty-monogram">v.</div>
                    <h2>给好奇心，留一片空白。</h2>
                    <p>{ready ? '选择一篇真实的文章，从这里开始。' : '正在打开你的本地文章…'}</p>
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
