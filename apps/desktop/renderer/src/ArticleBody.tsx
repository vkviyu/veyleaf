import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ImageOff, Download, RefreshCw } from 'lucide-react';
import type { ImageReference, CachedImage } from '../../../../contracts/domain';

function ArticleImage({
  articleId,
  reference,
  allowRemote,
  scroll,
}: {
  articleId: string;
  reference: ImageReference;
  allowRemote: boolean;
  scroll: RefObject<HTMLDivElement | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [image, setImage] = useState<CachedImage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [request, setRequest] = useState(0);
  const [individualRemote, setIndividualRemote] = useState(false);
  const remote = allowRemote || individualRemote;
  useEffect(() => {
    if (!host.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { root: scroll.current, rootMargin: '500px' },
    );
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || image) return;
    let active = true;
    setLoading(true);
    setError('');
    window.veyleaf
      .image(articleId, reference.id, !remote)
      .then((value) => {
        if (
          !['image/jpeg', 'image/png'].includes(value.mime) ||
          !value.data ||
          value.width < 1 ||
          value.height < 1
        )
          throw new Error('图片缓存格式无效');
        if (active) setImage(value);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (remote) setError('图片暂时无法加载，可重试或阅读原文。');
        else
          setError(
            String(error).includes('图片尚未缓存')
              ? '图片尚未缓存'
              : '图片缓存暂时不可用，可重试或阅读原文。',
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible, remote, request]);
  const width = image?.width || reference.width || 16;
  const height = image?.height || reference.height || 9;
  const aspect = Math.max(0.2, Math.min(5, width / height));
  useLayoutEffect(() => {
    if (host.current?.parentElement) host.current.parentElement.style.aspectRatio = String(aspect);
  }, [aspect]);
  return (
    <div
      ref={host}
      className={`cached-image ${image ? 'ready' : ''}`}
      style={{ aspectRatio: String(aspect) }}
    >
      {image ? (
        <img
          src={`data:${image.mime};base64,${image.data}`}
          width={image.width}
          height={image.height}
          alt={reference.alt || '文章配图'}
          decoding="async"
          onError={() => {
            setImage(null);
            setError('本地图片无法显示，请重试');
          }}
        />
      ) : (
        <div className="image-status">
          {loading ? <RefreshCw size={20} className="spin" /> : <ImageOff size={20} />}
          <span>{loading ? '正在准备图片…' : error || '配图按需加载'}</span>
          {!loading && (
            <button
              className="soft-button"
              onClick={() => {
                setIndividualRemote(true);
                setRequest((n) => n + 1);
              }}
            >
              <Download size={13} />
              {remote && error ? '重试图片' : '加载这张图片'}
            </button>
          )}
          {!loading && (
            <small>{remote ? '失败不会影响正文阅读' : '将连接原图来源；成功后可离线查看'}</small>
          )}
        </div>
      )}
    </div>
  );
}

export function ArticleBody({
  html,
  articleId,
  images,
  allowRemote,
  scroll,
  onOpenLink,
}: {
  html: string;
  articleId: string;
  images: ImageReference[];
  allowRemote: boolean;
  scroll: RefObject<HTMLDivElement | null>;
  onOpenLink(url: string): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  // React compares this prop by identity. Recreating it on every render resets
  // innerHTML and detaches the live image portal targets, even for equal text.
  const content = useMemo(() => ({ __html: html }), [html]);
  const [slots, setSlots] = useState<HTMLElement[]>([]);
  useEffect(() => {
    setSlots([...(root.current?.querySelectorAll<HTMLElement>('[data-image-id]') ?? [])]);
  }, [html]);
  const references = new Map(images.map((image) => [image.id, image]));
  return (
    <>
      <div
        ref={root}
        className="article-body"
        onClick={(event) => {
          const link = (event.target as HTMLElement).closest('a');
          if (link) {
            event.preventDefault();
            const href = link.getAttribute('href');
            if (href) onOpenLink(href);
          }
        }}
        dangerouslySetInnerHTML={content}
      />
      {slots.map((slot, index) => {
        const reference = references.get(slot.dataset.imageId!);
        return reference
          ? createPortal(
              <ArticleImage
                articleId={articleId}
                reference={reference}
                allowRemote={allowRemote}
                scroll={scroll}
              />,
              slot,
              `${reference.id}-${index}`,
            )
          : null;
      })}
    </>
  );
}
