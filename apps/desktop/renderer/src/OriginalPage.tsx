import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  RefreshCw,
  X,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type { OriginalPageAction, OriginalPageState } from '../../../../contracts/original-page';

/** React owns trusted controls; main positions an unprivileged native view over only the host. */
export function OriginalPage({
  url,
  focused,
  onFocus,
  onClose,
}: {
  url: string;
  focused: boolean;
  onFocus(): void;
  onClose(): void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<OriginalPageState>({
    id,
    url,
    loading: true,
    error: '',
    notice: '',
    popupURL: '',
    canGoBack: false,
    canGoForward: false,
    closed: false,
  });
  const host = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const report = (error: unknown) =>
    setState((old) => ({
      ...old,
      loading: false,
      error: String(error).replace(/^Error invoking remote method '[^']+': Error: /, ''),
    }));

  useLayoutEffect(() => {
    const element = host.current!;
    let active = true;
    let pendingFrame = 0;
    const api = window.veyleaf.originalPage;
    const bounds = () => {
      const rect = element.getBoundingClientRect();
      return {
        x: Math.max(0, rect.x),
        y: Math.max(0, rect.y),
        width: Math.max(0, rect.width),
        height: Math.max(0, rect.height),
      };
    };
    const unsubscribe = api.onState((next) => {
      if (!active || next.id !== id) return;
      if (next.closed) close.current();
      else setState(next);
    });
    const failed = (error: unknown) => {
      if (active) report(error);
    };
    void api.open(id, url, bounds()).catch(failed);
    const resize = () => {
      cancelAnimationFrame(pendingFrame);
      pendingFrame = requestAnimationFrame(() => {
        void api.resize(id, bounds()).catch(failed);
      });
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(element);
    window.addEventListener('resize', resize);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
      }
    };
    window.addEventListener('keydown', keydown);
    return () => {
      active = false;
      observer?.disconnect();
      cancelAnimationFrame(pendingFrame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', keydown);
      unsubscribe();
      // IDs make a late close harmless if a different article has already opened a view.
      void api.close(id).catch(() => {});
    };
  }, [id, url]);

  const action = (value: OriginalPageAction) =>
    void window.veyleaf.originalPage.action(id, value).catch(reportAction);
  function reportAction(error: unknown) {
    // Native content sits above the host: operation failures belong in trusted chrome,
    // not in a placeholder that may be covered by a successfully loaded website.
    setState((old) => ({ ...old, notice: String(error) }));
  }
  let address: URL | null = null;
  try {
    address = new URL(state.url);
  } catch {
    /* Main reports malformed source URLs as an error. */
  }
  return (
    <section className="original-page" aria-label="网页原文">
      <div className="original-toolbar">
        <button className="text-button" onClick={onClose} title="返回阅读版 · Esc">
          <BookOpen size={15} /> 返回阅读版
        </button>
        <div className="toolbar-actions">
          <button
            className="icon-button"
            aria-label="网页后退"
            disabled={!state.canGoBack}
            onClick={() => action('back')}
          >
            <ArrowLeft size={15} />
          </button>
          <button
            className="icon-button"
            aria-label="网页前进"
            disabled={!state.canGoForward}
            onClick={() => action('forward')}
          >
            <ArrowRight size={15} />
          </button>
          <button
            className="icon-button"
            aria-label={state.loading ? '停止网页加载' : '刷新网页'}
            onClick={() => action(state.loading ? 'stop' : 'reload')}
          >
            {state.loading ? <X size={15} /> : <RefreshCw size={15} />}
          </button>
          <button
            className="icon-button"
            aria-label={focused ? '退出网页专注' : '专注查看网页'}
            onClick={onFocus}
          >
            {focused ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button
            className="icon-button"
            aria-label="在外部浏览器打开当前网页"
            title="在外部浏览器打开"
            onClick={() => void window.veyleaf.openExternal(state.url).catch(reportAction)}
          >
            <ArrowUpRight size={16} />
          </button>
        </div>
      </div>
      <div className="original-address" title={state.url}>
        <span>{address?.protocol === 'http:' ? 'HTTP · 未加密' : '网页原文'}</span>
        <span>{address?.host || '地址无效'}</span>
        {state.loading && <RefreshCw size={12} className="spin" />}
      </div>
      {state.notice && (
        <div className="original-notice" role="status">
          <span>{state.notice}</span>
          {state.popupURL && (
            <button
              className="text-button"
              title={state.popupURL}
              onClick={() => action('open-popup')}
            >
              在此处打开链接
            </button>
          )}
        </div>
      )}
      <div className="original-host" ref={host}>
        {(state.loading || state.error) && (
          <div className="original-placeholder" role={state.error ? 'alert' : 'status'}>
            <p>{state.error || '正在打开网站原页面…'}</p>
            {state.error && (
              <button className="soft-button" onClick={() => action('reload')}>
                <RefreshCw size={14} /> 重新加载
              </button>
            )}
          </div>
        )}
      </div>
      <div className="original-footer">网站直接联网 · 不受阅读版图片开关控制 · Esc 返回</div>
    </section>
  );
}
