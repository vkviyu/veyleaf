import type { ReadingAnchor } from '../../../../contracts/domain';

const blockSelector = '[data-read-block]';
const inset = 16;
const normalized = (text: string) => text.replace(/\s+/g, ' ').trim();

function hash(text: string): string {
  let a = 2166136261,
    b = 2246822519;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b ^ text.charCodeAt(i), 3266489917);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** IDs are based on content, never sibling indices. Identical blocks are disambiguated. */
export function markReadingBlocks(root: HTMLElement): void {
  const selector = 'p,h1,h2,h3,h4,h5,h6,pre,li,table,blockquote,div,[data-image-id]';
  const counts = new Map<string, number>();
  for (const node of root.querySelectorAll<HTMLElement>(selector)) {
    if (node.querySelector(selector)) continue;
    const identity = node.dataset.imageId
      ? `image:${node.dataset.imageId}`
      : `${node.tagName}:${normalized(node.textContent ?? '')}`;
    if (!node.dataset.imageId && !normalized(node.textContent ?? '')) continue;
    const id = `b-${hash(identity)}`;
    const count = counts.get(id) ?? 0;
    counts.set(id, count + 1);
    node.dataset.readBlock = `${id}-${count}`;
  }
}

function textNodes(block: HTMLElement): Text[] {
  // Image status text changes during loading and must not be used as an anchor.
  if (block.dataset.imageId || block.tagName === 'TABLE') return [];
  const walker = block.ownerDocument.createTreeWalker(block, 4);
  const result: Text[] = [];
  while (walker.nextNode()) result.push(walker.currentNode as Text);
  return result;
}

function characterRect(nodes: Text[], offset: number): DOMRect | null {
  let left = offset;
  for (const node of nodes) {
    if (left < node.length) {
      const range = node.ownerDocument.createRange();
      range.setStart(node, left);
      range.setEnd(node, Math.min(left + 1, node.length));
      const rect = range.getBoundingClientRect();
      return rect.height ? rect : null;
    }
    left -= node.length;
  }
  return null;
}

function lineOffset(nodes: Text[], y: number): number {
  let low = 0,
    high = nodes.reduce((n, node) => n + node.length, 0);
  while (low < high) {
    const mid = (low + high) >>> 1;
    const rect = characterRect(nodes, mid);
    if (rect && rect.bottom <= y) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function capturePosition(scroller: HTMLElement): ReadingAnchor {
  if (scroller.scrollTop <= 2) return { blockId: 'start', textOffset: 0, offset: 0, quote: '' };
  if (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 2)
    return { blockId: 'end', textOffset: 0, offset: 0, quote: '' };
  const y = scroller.getBoundingClientRect().top + inset;
  const blocks = [...scroller.querySelectorAll<HTMLElement>(blockSelector)];
  const block = blocks.find((b) => b.getBoundingClientRect().bottom > y) ?? blocks.at(-1);
  if (!block) return { blockId: 'start', textOffset: 0, offset: 0, quote: '' };
  const nodes = textNodes(block);
  const textOffset = lineOffset(nodes, y);
  const rect = characterRect(nodes, textOffset) ?? block.getBoundingClientRect();
  return {
    blockId: block.dataset.readBlock!,
    textOffset,
    offset: Math.max(-20000, Math.min(20000, y - rect.top)),
    quote: normalized(block.textContent ?? '').slice(0, 160),
  };
}

export function findAnchorBlock(root: HTMLElement, anchor: ReadingAnchor): HTMLElement | null {
  const blocks = [...root.querySelectorAll<HTMLElement>(blockSelector)];
  const exact = blocks.find((b) => b.dataset.readBlock === anchor.blockId);
  if (exact) return exact;
  if (anchor.quote.length < 12) return null;
  const candidates = blocks.filter((b) => normalized(b.textContent ?? '').startsWith(anchor.quote));
  return candidates.length === 1 ? candidates[0] : null;
}

export function restorePosition(scroller: HTMLElement, anchor: ReadingAnchor): boolean {
  if (anchor.blockId === 'start') {
    scroller.scrollTop = 0;
    return true;
  }
  if (anchor.blockId === 'end') {
    scroller.scrollTop = scroller.scrollHeight;
    return true;
  }
  const block = findAnchorBlock(scroller, anchor);
  if (!block) return false;
  const rect = characterRect(textNodes(block), anchor.textOffset) ?? block.getBoundingClientRect();
  scroller.scrollTop += rect.top + anchor.offset - (scroller.getBoundingClientRect().top + inset);
  return true;
}
