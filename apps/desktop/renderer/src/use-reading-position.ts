import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { ArticleDetail, ReadingAnchor, ReadingPatch } from '../../../../contracts/domain';
import { capturePosition, restorePosition } from './reading-position';

/** Owns scroll restoration; content reflow and user scrolling are distinct events. */
export function useReadingPosition(
  scroll: RefObject<HTMLDivElement | null>,
  article: ArticleDetail | null,
  layout: string,
) {
  const anchor = useRef<ReadingAnchor | null>(null);
  const initialized = useRef(false);
  const programmatic = useRef(false);
  const pendingFrame = useRef(0);
  const [notice, setNotice] = useState('');

  function settle() {
    cancelAnimationFrame(pendingFrame.current);
    pendingFrame.current = requestAnimationFrame(() => {
      programmatic.current = false;
    });
  }
  function maintain() {
    if (!scroll.current || !initialized.current || !anchor.current) return;
    programmatic.current = true;
    restorePosition(scroll.current, anchor.current);
    settle();
  }

  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el || !article || initialized.current) return;
    programmatic.current = true;
    let restoredAnchor: ReadingAnchor | null = null;
    if (article.state.anchor) {
      if (!restorePosition(el, article.state.anchor)) {
        el.scrollTop = 0;
        setNotice('正文中的原阅读段落已改变，已回到开头；笔记与收藏不受影响。');
      } else {
        restoredAnchor = article.state.anchor;
      }
      if (restoredAnchor && article.state.positionRevision !== article.revision)
        setNotice('正文已更新，已定位到仍能识别的原阅读段落。');
    } else if (article.state.progress > 0 && article.state.positionRevision === article.revision) {
      el.scrollTop = article.state.progress * Math.max(0, el.scrollHeight - el.clientHeight);
      setNotice('已迁移旧版的近似位置；从这次阅读开始按正文段落保存。');
    }
    initialized.current = true;
    anchor.current = restoredAnchor ?? capturePosition(el);
    settle();
    const content = el.querySelector<HTMLElement>('.article-page');
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(maintain);
    if (content) observer?.observe(content);
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(pendingFrame.current);
    };
  }, [article?.id]);

  useLayoutEffect(maintain, [layout]);

  return {
    notice,
    capture() {
      if (scroll.current && initialized.current && !programmatic.current)
        anchor.current = capturePosition(scroll.current);
    },
    patch(): ReadingPatch {
      if (!scroll.current || !article || !initialized.current || !anchor.current) return {};
      const el = scroll.current;
      return {
        anchor: anchor.current,
        positionRevision: article.revision,
        progress: Math.max(
          0,
          Math.min(1, el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)),
        ),
      };
    },
  };
}
