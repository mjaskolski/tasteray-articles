/**
 * Rewriting origin URLs into the public /articles space.
 *
 * - mapPublicUrl: one URL value (an attribute, a Location header, a Link target).
 * - rewriteOriginText: free text (JSON-LD, runtime config, XML, markdown, JS) where only
 *   the absolute origin host can need replacing.
 * - rewriteCss: CSS, where root-relative url(/fonts/..) also has to move under /articles.
 */
import { PUBLIC_BASE, PUBLIC_ORIGIN } from './routes';

const FARM = String.raw`landing-farm\.wondelai\.workers\.dev`;
const ABSOLUTE_FARM = new RegExp(`^(?:https?:)?//${FARM}(?=[/?#]|$)`, 'i');
const ASSET_PATH = /^\/(?:_astro|css|fonts)\//;
const FAVICON_PATH = /^\/favicon\.svg(?=[?#]|$)/;
const TENANT_PATH = /^\/tasteray\.com(?=[/?#]|$)/;
const TENANT_ARTICLES_PREFIX = /^\/articles(?=[/?#]|$)/;
const OWN_INDEX = /^\/articles(?=[?#]|$)/;
const PUBLIC_INDEX = new RegExp(`^${PUBLIC_BASE.replaceAll(/[.]/g, String.raw`\.`)}(?=[?#]|$)`);

/** Maps one URL value into the public space. Values it does not recognise come back unchanged. */
export function mapPublicUrl(value: string): string {
  // The index is canonical with a trailing slash, so links to /articles skip a redirect hop.
  if (PUBLIC_INDEX.test(value)) {
    return `${PUBLIC_BASE}/${value.slice(PUBLIC_BASE.length)}`;
  }

  const absolute = ABSOLUTE_FARM.exec(value);
  const path = absolute ? value.slice(absolute[0].length) : value;
  if (!path.startsWith('/')) {
    return value;
  }

  if (TENANT_PATH.test(path)) {
    const rest = path.slice('/tasteray.com'.length).replace(TENANT_ARTICLES_PREFIX, '');
    const publicPath = /^(?:[?#]|$)/.test(rest) ? `/articles/${rest}` : `/articles${rest}`;
    return absolute ? `${PUBLIC_ORIGIN}${publicPath}` : publicPath;
  }
  if (ASSET_PATH.test(path) || FAVICON_PATH.test(path)) {
    return `/articles${path}`;
  }
  if (OWN_INDEX.test(path)) {
    return `/articles/${path.slice('/articles'.length)}`;
  }
  return value;
}

/** srcset-style lists: candidates are separated by a comma followed by whitespace (URLs may contain bare commas). */
export function mapSrcset(value: string): string {
  return value
    .split(/(,\s+)/)
    .map((part, i) => {
      if (i % 2 === 1) {
        return part;
      }
      const match = /^(\s*)(\S+)([\s\S]*)$/.exec(part);
      return match ? `${match[1]}${mapPublicUrl(match[2])}${match[3]}` : part;
    })
    .join('');
}

const ORIGIN_TENANT_ABSOLUTE = new RegExp(`(?:https?:)?(\\\\?/){2}${FARM}\\\\?/tasteray\\.com(?:\\\\?/articles)?`, 'gi');
const ORIGIN_ASSET_ABSOLUTE = new RegExp(`(?:https?:)?(\\\\?/){2}${FARM}(\\\\?/)(_astro|css|fonts)(\\\\?/)`, 'gi');

/** Replaces absolute origin URLs (also JSON-escaped `https:\/\/...`) wherever they occur in text. Idempotent. */
export function rewriteOriginText(text: string): string {
  return text
    .replaceAll(ORIGIN_TENANT_ABSOLUTE, (_m, slash: string) => PUBLIC_BASE.replaceAll('/', slash))
    .replaceAll(ORIGIN_ASSET_ABSOLUTE, (_m, s1: string, s2: string, dir: string, s3: string) => `${PUBLIC_BASE.replaceAll('/', s1)}${s2}${dir}${s3}`);
}

const CSS_URL = /url\(\s*(["']?)([^"')\s]+)\1\s*\)/g;

export function rewriteCss(text: string): string {
  return rewriteOriginText(text).replaceAll(CSS_URL, (_m, quote: string, url: string) => `url(${quote}${mapPublicUrl(url)}${quote})`);
}
