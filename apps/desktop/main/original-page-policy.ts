import { BlockList, isIP } from 'node:net';
import type { PageBounds, OriginalPageAction } from '../../../contracts/original-page';
import { externalURL } from './validation';

const privateNetworks = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  privateNetworks.addSubnet(address, prefix, 'ipv4');
const globalIPv6 = new BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');
privateNetworks.addSubnet('2001::', 23, 'ipv6');
privateNetworks.addSubnet('2001:db8::', 32, 'ipv6');
privateNetworks.addSubnet('2002::', 16, 'ipv6');

/** Syntactic network boundary, complemented by Chromium's denied local-network permissions.
 * This is not a DNS-pinning proxy; it deliberately does not claim to prevent every DNS rebind. */
export function originalURL(value: unknown): string {
  const url = new URL(externalURL(value));
  const host = url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
  const ip = isIP(host);
  if (
    url.port ||
    (!ip &&
      (!host.includes('.') || /(?:^|\.)(localhost|local|internal|test|invalid)$/.test(host))) ||
    (ip === 4 && privateNetworks.check(host, 'ipv4')) ||
    (ip === 6 && (!globalIPv6.check(host, 'ipv6') || privateNetworks.check(host, 'ipv6')))
  )
    throw new Error('应用内只允许访问普通公网网站，不允许本机、内网或自定义端口');
  return url.href;
}

export function allowedPageRequest(value: string): boolean {
  try {
    const url = new URL(value);
    if (['data:', 'blob:', 'about:'].includes(url.protocol)) return true;
    if (url.protocol === 'wss:') url.protocol = 'https:';
    if (url.protocol === 'ws:') url.protocol = 'http:';
    originalURL(url.href);
    return true;
  } catch {
    return false;
  }
}

export function pageID(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9-]{36}$/.test(value))
    throw new Error('网页会话标识无效');
  return value;
}
export function pageAction(value: unknown): OriginalPageAction {
  if (
    typeof value !== 'string' ||
    !['back', 'forward', 'reload', 'stop', 'open-popup'].includes(value)
  )
    throw new Error('网页操作无效');
  return value as OriginalPageAction;
}
export function pageBounds(value: unknown): PageBounds {
  if (!value || typeof value !== 'object') throw new Error('网页区域无效');
  const result = {} as PageBounds;
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    const number = (value as PageBounds)[key];
    if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 || number > 50_000)
      throw new Error('网页区域无效');
    result[key] = number;
  }
  return result;
}
export function clipPageBounds(
  bounds: PageBounds,
  zoom: number,
  width: number,
  height: number,
): PageBounds {
  const x = Math.min(width, Math.round(bounds.x * zoom));
  const y = Math.min(height, Math.round(bounds.y * zoom));
  return {
    x,
    y,
    width: Math.max(0, Math.min(width - x, Math.round(bounds.width * zoom))),
    height: Math.max(0, Math.min(height - y, Math.round(bounds.height * zoom))),
  };
}
