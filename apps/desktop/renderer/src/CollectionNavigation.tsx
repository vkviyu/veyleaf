import { ChevronLeft, ChevronRight } from 'lucide-react';
import { collectionPage } from './collection';

export function ListPagination({
  total,
  page,
  onPage,
}: {
  total: number;
  page: number;
  onPage(page: number): void;
}) {
  const { index, count, start, end } = collectionPage(total, page);
  return (
    <nav className="list-bottom" aria-label="文章列表分页">
      <button
        className="text-button"
        aria-label="上一页"
        disabled={index === 0}
        onClick={() => onPage(index - 1)}
      >
        <ChevronLeft size={14} /> 上一页
      </button>
      <span
        aria-live="polite"
        title={total ? `第 ${start + 1}–${end} 篇，共 ${total} 篇` : '暂无文章'}
      >
        {total ? `${index + 1} / ${count} 页` : '0 篇'}
      </span>
      <button
        className="text-button"
        aria-label="下一页"
        disabled={index === count - 1}
        onClick={() => onPage(index + 1)}
      >
        下一页 <ChevronRight size={14} />
      </button>
    </nav>
  );
}

export function ReaderNavigation({
  index,
  total,
  context,
  onMove,
}: {
  index: number;
  total: number;
  context: string;
  onMove(offset: -1 | 1): void;
}) {
  return (
    <nav className="reader-navigation" aria-label="阅读器文章切换">
      <button
        className="text-button"
        aria-label="上一篇文章"
        title="上一篇文章 · K"
        disabled={index <= 0}
        onClick={() => onMove(-1)}
      >
        <ChevronLeft size={14} /> 上一篇
      </button>
      <span
        className="reader-navigation-context"
        title={`按「${context}」的完整列表顺序切换，与列表页码无关`}
      >
        {index < 0 ? '当前文章不在此列表' : `${context} · ${index + 1} / ${total}`}
      </span>
      <button
        className="text-button"
        aria-label="下一篇文章"
        title="下一篇文章 · J"
        disabled={index < 0 || index >= total - 1}
        onClick={() => onMove(1)}
      >
        下一篇 <ChevronRight size={14} />
      </button>
    </nav>
  );
}
