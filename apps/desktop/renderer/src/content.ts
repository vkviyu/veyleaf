import DOMPurify from 'dompurify';
import type { ImageReference } from '../../../../contracts/domain';
import { markReadingBlocks } from './reading-position';

/** No remote resource loads: feed HTML is text/links/layout, never an app surface. */
export function safeArticleHTML(
  html: string,
  baseURL: string,
  references: ImageReference[] = [],
): { html: string; imageCount: number } {
  const referenceURLs = new Map(references.map((image) => [image.url, image]));
  DOMPurify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName !== 'img') return;
    const img = node as Element;
    img.removeAttribute('data-veyleaf-image');
    try {
      const url = new URL(img.getAttribute('src') ?? '', baseURL);
      url.hash = '';
      const reference = referenceURLs.get(url.href);
      if (reference) img.setAttribute('data-veyleaf-image', reference.id);
    } catch {}
  });
  let clean: string;
  try {
    clean = DOMPurify.sanitize(html, {
      ALLOWED_TAGS: [
        'p',
        'div',
        'span',
        'br',
        'hr',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'strong',
        'b',
        'em',
        'i',
        'u',
        's',
        'del',
        'blockquote',
        'pre',
        'code',
        'ul',
        'ol',
        'li',
        'a',
        'table',
        'thead',
        'tbody',
        'tfoot',
        'tr',
        'th',
        'td',
        'caption',
        'figure',
        'figcaption',
        'img',
        'small',
        'sup',
        'sub',
      ],
      ALLOWED_ATTR: ['href', 'alt', 'colspan', 'rowspan', 'data-veyleaf-image'],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    });
  } finally {
    DOMPurify.removeHook('uponSanitizeElement');
  }
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  const images = doc.querySelectorAll('img');
  for (const img of images) {
    const id = img.getAttribute('data-veyleaf-image');
    if (id) {
      const slot = doc.createElement('span');
      slot.className = 'article-image-slot';
      slot.dataset.imageId = id;
      const ref = references.find((image) => image.id === id)!;
      slot.style.aspectRatio = String(
        ref.width && ref.height ? Math.max(0.2, Math.min(5, ref.width / ref.height)) : 16 / 9,
      );
      img.replaceWith(slot);
      continue;
    }
    const placeholder = doc.createElement('p');
    placeholder.className = 'image-placeholder';
    placeholder.textContent = img.getAttribute('alt')
      ? `图片 · ${img.getAttribute('alt')}`
      : '此图片链接暂不支持 · 可通过「阅读原文」查看';
    img.replaceWith(placeholder);
  }
  markReadingBlocks(doc.body);
  for (const link of doc.querySelectorAll('a')) {
    try {
      const href = link.getAttribute('href');
      if (!href) throw new Error();
      const url = new URL(href, baseURL);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw new Error();
      link.setAttribute('href', url.href);
      link.setAttribute('rel', 'noopener noreferrer');
    } catch {
      link.removeAttribute('href');
    }
  }
  return { html: doc.body.innerHTML, imageCount: images.length };
}
