import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  CheckCheck,
  Maximize2,
  Minimize2,
  NotebookPen,
  X,
  Images,
} from 'lucide-react';
import type {
  ArticleDetail,
  ReadingPatch,
  ReadingState,
  Source,
} from '../../../../contracts/domain';
import { safeArticleHTML } from './content';
import { ArticleBody } from './ArticleBody';
import { useReadingPosition } from './use-reading-position';
import { OriginalPage } from './OriginalPage';

export interface ReaderHandle {
  flush(): Promise<boolean>;
}
interface Props {
  id: string;
  source?: Source;
  focused: boolean;
  layout: string;
  articleNavigation: ReactNode;
  onFocus(): void;
  onState(id: string, state: ReadingState): void;
  onError(error: unknown): void;
}
export function dateLabel(date: string): string {
  return date
    ? new Date(date).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
    : '发布时间未知';
}

export const Reader = forwardRef<ReaderHandle, Props>(function Reader(
  { id, source, focused, layout, onFocus, onState, onError, articleNavigation },
  ref,
) {
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState('');
  const [notesOpen, setNotesOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState('已保存在本机');
  const [fontSize, setFontSize] = useState(18);
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);
  const [originalURL, setOriginalURL] = useState('');
  const openingOriginal = useRef(false);
  const mounted = useRef(true);
  const scroll = useRef<HTMLDivElement>(null);
  const current = useRef<ArticleDetail | null>(null);
  const noteValue = useRef('');
  const position = useReadingPosition(scroll, article, `${fontSize}:${focused}:${layout}`);
  const timers = useRef<{
    note?: ReturnType<typeof setTimeout>;
    position?: ReturnType<typeof setTimeout>;
  }>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const safe = useMemo(
    () => (article ? safeArticleHTML(article.html, article.url, article.images) : null),
    [article?.html, article?.url, article?.images],
  );

  function save(patch: ReadingPatch): Promise<ReadingState> {
    const task = queue.current
      .catch(() => undefined)
      .then(() => window.veyleaf.updateReading(id, patch));
    queue.current = task;
    return task.then((state) => {
      if (current.current?.id === id) {
        current.current = { ...current.current, state };
        setArticle(current.current);
        onState(id, state);
      }
      return state;
    });
  }
  function positionPatch(): ReadingPatch {
    return position.patch();
  }
  async function flush(): Promise<boolean> {
    clearTimeout(timers.current.note);
    clearTimeout(timers.current.position);
    if (!current.current) return true;
    setSaveStatus('正在保存…');
    try {
      // Input can continue during a commit. Only acknowledge the latest draft.
      for (;;) {
        const draft = noteValue.current;
        await save({ ...positionPatch(), note: draft });
        if (draft === noteValue.current) break;
      }
      setSaveStatus('已保存在本机');
      return true;
    } catch (error) {
      setSaveStatus('保存失败 · 草稿仍在，请重试');
      onError(error);
      return false;
    }
  }
  useImperativeHandle(ref, () => ({ flush }));

  useEffect(() => {
    mounted.current = true;
    let active = true;
    window.veyleaf
      .article(id)
      .then(async (value) => {
        if (!active) return;
        current.current = value;
        noteValue.current = value.state.note;
        setArticle(value);
        setNote(value.state.note);
        try {
          await save({ opened: true });
        } catch (error) {
          onError(error);
        }
      })
      .catch((error) => {
        if (active) setLoadError(String(error));
      });
    return () => {
      active = false;
      mounted.current = false;
      clearTimeout(timers.current.note);
      clearTimeout(timers.current.position);
    };
  }, [id]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 's') {
        event.preventDefault();
        void flush();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const toggle = async (patch: ReadingPatch) => {
    try {
      await save(patch);
    } catch (error) {
      onError(error);
    }
  };
  const onScroll = () => {
    position.capture();
    clearTimeout(timers.current.position);
    timers.current.position = setTimeout(() => {
      void save(positionPatch()).catch(onError);
    }, 450);
  };
  const changeNote = (value: string) => {
    setNote(value);
    noteValue.current = value;
    setSaveStatus('尚未保存');
    clearTimeout(timers.current.note);
    timers.current.note = setTimeout(() => {
      void flush();
    }, 650);
  };
  const openOriginal = async (url: string) => {
    if (openingOriginal.current) return;
    openingOriginal.current = true;
    try {
      if (await flush()) {
        if (mounted.current) setOriginalURL(url);
      }
    } finally {
      openingOriginal.current = false;
    }
  };

  if (loadError)
    return (
      <section className="reader-empty">
        <h2>这篇文章暂时无法打开</h2>
        <p>{loadError}</p>
        {articleNavigation}
      </section>
    );
  if (!article || !safe)
    return (
      <section className="reader-empty" aria-busy="true">
        <div className="loading-leaf">v.</div>
        <p>从本机翻开这一页…</p>
        {articleNavigation}
      </section>
    );
  return (
    <section className="reader-shell" aria-label="文章阅读器">
      <div
        className="reader-local"
        inert={!!originalURL}
        aria-hidden={originalURL ? true : undefined}
      >
        <div className="reader-toolbar">
          <span className="reader-source">
            <span className={`source-dot ${article.sourceId}`} />
            {source?.name ?? article.sourceId}
          </span>
          <div className="toolbar-actions">
            <button
              className="text-button original-entry"
              aria-label="查看网页原文"
              title="在应用内查看网站原页面"
              onClick={() => void openOriginal(article.url)}
            >
              原文 <ArrowUpRight size={14} />
            </button>
            <button
              className="icon-button"
              title="缩小正文"
              aria-label="缩小正文"
              onClick={() => setFontSize((n) => Math.max(15, n - 1))}
            >
              <span className="font-small">A</span>
            </button>
            <button
              className="icon-button"
              title="放大正文"
              aria-label="放大正文"
              onClick={() => setFontSize((n) => Math.min(24, n + 1))}
            >
              <span className="font-large">A</span>
            </button>
            <span className="toolbar-divider" />
            <button
              className={`icon-button ${article.state.saved ? 'active' : ''}`}
              aria-label={article.state.saved ? '取消收藏' : '收藏文章'}
              title={article.state.saved ? '取消收藏' : '收藏文章'}
              onClick={() => void toggle({ saved: !article.state.saved })}
            >
              <Bookmark size={18} fill={article.state.saved ? 'currentColor' : 'none'} />
            </button>
            <button
              className={`icon-button ${notesOpen ? 'active' : ''}`}
              aria-label="阅读笔记"
              title="阅读笔记"
              onClick={() => setNotesOpen((v) => !v)}
            >
              <NotebookPen size={18} />
            </button>
            <button
              className="icon-button"
              aria-label={focused ? '退出专注阅读' : '专注阅读'}
              title="专注阅读 · F"
              onClick={onFocus}
            >
              {focused ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
          </div>
        </div>
        <div className="reader-scroll" ref={scroll} onScroll={onScroll}>
          <article
            className="article-page"
            style={{ '--reading-size': `${fontSize}px` } as React.CSSProperties}
          >
            <div className="article-kicker">
              {article.contentKind === 'feed' ? '订阅正文' : '来源描述 · 可能并非全文'}
              <span> / </span>
              {Math.max(1, Math.ceil(article.characterCount / 500))} 分钟估读
            </div>
            <h1 data-read-block="title">{article.title}</h1>
            <div className="article-byline">
              {article.author || source?.name}
              <span>·</span>
              <time dateTime={article.publishedAt}>{dateLabel(article.publishedAt)}</time>
            </div>
            {position.notice && <p className="content-notice">{position.notice}</p>}
            {(article.images?.length ?? 0) > 0 && (
              <div className="reader-image-controls">
                <span>
                  <Images size={14} />
                  {allowRemoteImages ? '本文图片按需联网加载' : '仅显示已缓存图片'}
                </span>
                <button
                  className="text-button"
                  onClick={() => setAllowRemoteImages((value) => !value)}
                >
                  {allowRemoteImages ? '停止新图片联网' : '加载本文图片'}
                </button>
              </div>
            )}
            <div className="article-rule" />
            <ArticleBody
              html={safe.html}
              articleId={id}
              images={article.images ?? []}
              allowRemote={allowRemoteImages}
              scroll={scroll}
              onOpenLink={(url) => void openOriginal(url)}
            />
            {!article.html && (
              <p className="content-notice">这个来源没有提供正文，请到原文阅读。</p>
            )}
            <footer className="article-footer">
              <span className="end-mark">✳</span>
              <h3>让值得读的，留下来。</h3>
              <p>
                内容来自{source?.name}。本地保存的是订阅源提供的内容，
                <br />
                图片经本地处理和缓存；GIF 仅显示首帧，部分格式需到原文查看。
              </p>
              <div className="article-footer-actions">
                <button
                  className={`soft-button ${article.state.read ? 'selected' : ''}`}
                  onClick={() => void toggle({ read: !article.state.read })}
                >
                  {article.state.read ? <CheckCheck size={16} /> : <Check size={16} />}
                  {article.state.read ? '已读完 · 撤销' : '标记为读完'}
                </button>
                <button className="text-button" onClick={() => void openOriginal(article.url)}>
                  阅读原文 <ArrowUpRight size={15} />
                </button>
              </div>
            </footer>
          </article>
        </div>
        <div className="reader-bottom">{articleNavigation}</div>
        {notesOpen && (
          <aside className="note-panel" aria-label="本篇笔记">
            <div className="note-heading">
              <span>
                <NotebookPen size={17} /> 随手记
              </span>
              <button
                className="icon-button"
                aria-label="收起笔记"
                onClick={() => setNotesOpen(false)}
              >
                <X size={17} />
              </button>
            </div>
            <p>给这一页，留一点自己的想法。</p>
            <textarea
              aria-label="笔记内容"
              placeholder="记下一句话、一个问题，或此刻的灵感…"
              value={note}
              maxLength={20000}
              onChange={(event) => changeNote(event.target.value)}
            />
            <div className="note-status">
              <span role="status">{saveStatus}</span>
              <button className="text-button" onClick={() => void flush()}>
                保存 ⌘S
              </button>
            </div>
            <small>只保存在本机 SQLite 中，不会上传。切换文章和正常退出时会等待保存完成。</small>
          </aside>
        )}
      </div>
      {originalURL && (
        <OriginalPage
          key={originalURL}
          url={originalURL}
          focused={focused}
          onFocus={onFocus}
          onClose={() => setOriginalURL('')}
        />
      )}
    </section>
  );
});
