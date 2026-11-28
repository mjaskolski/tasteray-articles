/**
 * Public URL space (www.tasteray.com/articles/...) -> origin URL space
 * (landing-farm.wondelai.workers.dev/tasteray.com/... and /_astro, /css, /fonts).
 *
 * Interface: route(url) says what to do with a request. All path policy lives here.
 */

export const ORIGIN_HOST = 'https://landing-farm.wondelai.workers.dev';
export const ORIGIN_BASE = `${ORIGIN_HOST}/tasteray.com`;
export const PUBLIC_ORIGIN = 'https://www.tasteray.com';
export const PUBLIC_BASE = `${PUBLIC_ORIGIN}/articles`;

/** Asset class decides the cache policy. `null` is a content page or a file the origin serves per tenant. */
export type AssetClass = 'hashed' | 'css' | 'font' | 'static' | null;

export type Route =
  | { kind: 'redirect'; location: string }
  | { kind: 'proxy'; originUrl: string; asset: AssetClass }
  | { kind: 'not-found' };

/** Query parameters that never change the origin's response. Dropping them keeps the edge cache from fragmenting. */
const TRACKING_PARAM = /^(utm_[a-z_]+|fbclid|gclid|gbraid|wbraid|msclkid|dclid|twclid|ttclid|yclid|mc_cid|mc_eid|_ga|_gl|igshid|ref_src)$/i;

function cleanSearch(search: string): string {
  if (!search) {
    return '';
  }
  const params = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(search)) {
    if (!TRACKING_PARAM.test(key)) {
      params.append(key, value);
    }
  }
  const out = params.toString();
  return out ? `?${out}` : '';
}

export function route(url: URL): Route {
  const path = url.pathname;
  if (path !== '/articles' && !path.startsWith('/articles/')) {
    return { kind: 'not-found' };
  }
  const rest = path.slice('/articles'.length); // '' or '/...'

  // Assets live at the origin root, not under the tenant.
  if (rest.startsWith('/_astro/')) {
    return asset(rest, url, 'hashed');
  }
  if (rest.startsWith('/css/')) {
    return asset(rest, url, 'css');
  }
  if (rest.startsWith('/fonts/')) {
    return asset(rest, url, 'font');
  }
  if (rest === '/favicon.svg') {
    return asset(rest, url, 'static');
  }

  // The index is canonical WITH a trailing slash (origin canonical, sitemap and JSON-LD all say /articles/).
  if (rest === '') {
    return { kind: 'redirect', location: `${url.origin}/articles/${url.search}` };
  }
  if (rest === '/') {
    return { kind: 'proxy', originUrl: `${ORIGIN_BASE}/${cleanSearch(url.search)}`, asset: null };
  }

  // Everything else is canonical WITHOUT a trailing slash.
  if (rest.endsWith('/')) {
    return { kind: 'redirect', location: `${url.origin}/articles${rest.replace(/\/+$/, '')}${url.search}` };
  }
  return { kind: 'proxy', originUrl: `${ORIGIN_BASE}${rest}${cleanSearch(url.search)}`, asset: null };
}

function asset(rest: string, url: URL, asset: AssetClass): Route {
  return { kind: 'proxy', originUrl: `${ORIGIN_HOST}${rest}${url.search}`, asset };
}
