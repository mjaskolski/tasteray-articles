/**
 * Request and response header policy: what the origin may see, what the visitor gets back,
 * and how long each kind of response may be cached.
 */
import type { AssetClass } from './routes';
import { mapPublicUrl } from './urls';

const WANTS_MARKDOWN = /text\/markdown/i;

/** True when the visitor negotiates the markdown variant of an HTML URL (the origin answers per Accept). */
export function wantsMarkdown(request: Request, originUrl: string): boolean {
  return WANTS_MARKDOWN.test(request.headers.get('accept') ?? '') && !new URL(originUrl).pathname.endsWith('.md');
}

/**
 * Allowlist, not blocklist: Cookie (Clerk sessions live on .tasteray.com), Authorization, CF-* and
 * everything else stay at the edge. The origin reads Accept (markdown negotiation) and nothing else
 * (verified live: UA, Accept-Language, CF-IPCountry, X-Forwarded-For and Cookie do not change its output).
 */
export function originRequestHeaders(request: Request, markdown: boolean): Headers {
  const headers = new Headers();
  headers.set('accept', markdown ? 'text/markdown' : '*/*');
  for (const name of ['user-agent', 'if-none-match', 'if-modified-since']) {
    const value = request.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }
  return headers;
}

const DROPPED = ['set-cookie', 'set-cookie2', 'content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'report-to', 'nel', 'alt-svc', 'cf-ray', 'server', 'server-timing'];

/** Rewrites `<url>; rel=...` targets of a Link header. Commas inside <...> are kept intact. */
export function rewriteLinkHeader(value: string): string {
  return value.replaceAll(/<([^>]*)>/g, (_m, target: string) => `<${mapPublicUrl(target)}>`);
}

const DEFAULT_CACHE_CONTROL: Record<Exclude<AssetClass, null> | 'page', string> = {
  hashed: 'public, max-age=31536000, immutable',
  css: 'public, max-age=3600, stale-while-revalidate=86400',
  font: 'public, max-age=604800, stale-while-revalidate=2592000',
  static: 'public, max-age=3600, stale-while-revalidate=86400',
  page: 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400',
};

function cacheControl(origin: string | null, status: number, asset: AssetClass, hasCookie: boolean): string {
  if (hasCookie || status >= 500) {
    return 'private, no-store';
  }
  // 304 must carry the same lifetime as the 200 it revalidates: browsers copy its headers onto the stored response.
  if (status !== 200 && status !== 304) {
    return origin ?? 'no-store';
  }
  const fallback = DEFAULT_CACHE_CONTROL[asset ?? 'page'];
  // The origin sends `max-age=0, must-revalidate` for unhashed css/fonts but cannot validate them: use our TTLs.
  if (!origin || (asset !== null && /max-age=0\b/.test(origin))) {
    return fallback;
  }
  return origin;
}

export interface ResponseOptions {
  status: number;
  asset: AssetClass;
  /** The body is rewritten, so the origin's validators no longer describe it. */
  rewritten: boolean;
  markdown: boolean;
}

export function publicResponseHeaders(origin: Headers, options: ResponseOptions): Headers {
  const headers = new Headers(origin);
  const hadCookie = origin.has('set-cookie');
  for (const name of DROPPED) {
    headers.delete(name);
  }
  if (options.rewritten) {
    headers.delete('etag');
    headers.delete('last-modified');
  }
  const link = origin.get('link');
  if (link) {
    headers.set('link', rewriteLinkHeader(link));
  }
  headers.set('cache-control', cacheControl(origin.get('cache-control'), options.status, options.asset, hadCookie));
  if (options.markdown && !/\baccept\b/i.test(headers.get('vary') ?? '')) {
    headers.append('vary', 'Accept');
  }
  return headers;
}

/** Edge-cache options for the origin fetch. Origin Cache-Control is honoured unless a class says otherwise. */
export function edgeCacheOptions(asset: AssetClass, markdown: boolean): RequestInitCfProperties {
  if (markdown) {
    return { cacheEverything: false };
  }
  switch (asset) {
    case 'hashed':
      return { cacheEverything: true, cacheTtlByStatus: { '200-299': 31_536_000, '300-599': -1 } };
    case 'css':
    case 'static':
      return { cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '300-599': -1 } };
    case 'font':
      return { cacheEverything: true, cacheTtlByStatus: { '200-299': 604_800, '300-599': -1 } };
    default:
      // Unlisted statuses (200s) follow the origin's Cache-Control; redirects, 4xx and 5xx are never stored.
      return { cacheEverything: true, cacheTtlByStatus: { '300-599': -1 } };
  }
}
