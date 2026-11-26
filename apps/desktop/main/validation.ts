import type { LayoutMode, ReadingPatch } from '../../../contracts/domain';

export function layoutMode(value: unknown): LayoutMode {
  if (value !== 'top' && value !== 'columns') throw new Error('阅读布局无效');
  return value;
}

export function articleID(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/.test(value)) throw new Error('文章标识无效');
  return value;
}
export function searchQuery(value: unknown): string {
  if (typeof value !== 'string' || [...value].length > 100) throw new Error('搜索词最多 100 字');
  return value.trim();
}
export function readingPatch(value: unknown): ReadingPatch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('保存参数无效');
  const patch = value as Record<string, unknown>;
  const allowed = ['saved', 'read', 'opened', 'progress', 'positionRevision', 'note', 'anchor'];
  if (Object.keys(patch).some((key) => !allowed.includes(key))) throw new Error('未知的保存参数');
  for (const key of ['saved', 'read', 'opened'])
    if (key in patch && typeof patch[key] !== 'boolean') throw new Error('保存参数类型无效');
  if ('note' in patch && (typeof patch.note !== 'string' || [...patch.note].length > 20_000))
    throw new Error('笔记最多 20,000 字');
  if (
    'progress' in patch &&
    (typeof patch.progress !== 'number' ||
      !Number.isFinite(patch.progress) ||
      patch.progress < 0 ||
      patch.progress > 1)
  )
    throw new Error('阅读位置无效');
  if (
    'positionRevision' in patch &&
    (typeof patch.positionRevision !== 'string' || !/^[a-f0-9]{64}$/.test(patch.positionRevision))
  )
    throw new Error('正文版本无效');
  if ('progress' in patch && !('positionRevision' in patch)) throw new Error('缺少正文版本');
  if ('anchor' in patch) {
    const a = patch.anchor as Record<string, unknown>;
    if (
      !a ||
      typeof a !== 'object' ||
      Array.isArray(a) ||
      Object.keys(a).some((k) => !['blockId', 'textOffset', 'offset', 'quote'].includes(k)) ||
      typeof a.blockId !== 'string' ||
      !/^[a-z0-9-]{1,100}$/.test(a.blockId) ||
      typeof a.textOffset !== 'number' ||
      !Number.isInteger(a.textOffset) ||
      a.textOffset < 0 ||
      a.textOffset > 5_000_000 ||
      typeof a.offset !== 'number' ||
      !Number.isFinite(a.offset) ||
      Math.abs(a.offset) > 20000 ||
      typeof a.quote !== 'string' ||
      [...a.quote].length > 200 ||
      !patch.positionRevision
    )
      throw new Error('正文锚点无效');
  }
  return patch;
}
export function externalURL(value: unknown): string {
  if (typeof value !== 'string' || value.length > 8192) throw new Error('链接无效');
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !url.hostname)
    throw new Error('只允许打开普通网页链接');
  return url.href;
}
