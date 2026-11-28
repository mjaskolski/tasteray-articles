import { describe, expect, it } from 'vitest';
import { mapPublicUrl, mapSrcset, rewriteCss, rewriteOriginText } from '../src/urls';

describe('mapPublicUrl', () => {
  it.each([
    // root-relative, as the real origin emits them
    ['/_astro/FooterAstro.DP133kqb.css', '/articles/_astro/FooterAstro.DP133kqb.css'],
    ['/css/sites/tasteray.com.css', '/articles/css/sites/tasteray.com.css'],
    ['/fonts/figtree-latin.woff2', '/articles/fonts/figtree-latin.woff2'],
    ['/favicon.svg', '/articles/favicon.svg'],
    ['/articles', '/articles/'],
    ['/articles#how-it-works', '/articles/#how-it-works'],
    ['/articles/about', '/articles/about'],
    ['/articles/favicon.ico', '/articles/favicon.ico'],
    // origin virtual-folder paths
    ['/tasteray.com/articles/about', '/articles/about'],
    ['/tasteray.com/articles', '/articles/'],
    ['/tasteray.com', '/articles/'],
    ['/tasteray.com/about', '/articles/about'],
    // absolute origin URLs
    ['https://landing-farm.wondelai.workers.dev/tasteray.com/about', 'https://www.tasteray.com/articles/about'],
    ['https://landing-farm.wondelai.workers.dev/tasteray.com', 'https://www.tasteray.com/articles/'],
    ['//landing-farm.wondelai.workers.dev/tasteray.com/x', 'https://www.tasteray.com/articles/x'],
    ['https://landing-farm.wondelai.workers.dev/_astro/a.js', '/articles/_astro/a.js'],
    ['//landing-farm.wondelai.workers.dev/css/a.css', '/articles/css/a.css'],
    // already public: only the bare index gains its slash
    ['https://www.tasteray.com/articles', 'https://www.tasteray.com/articles/'],
    ['https://www.tasteray.com/articles/', 'https://www.tasteray.com/articles/'],
    ['https://www.tasteray.com/articles/movies-similar-to-apocalypto', 'https://www.tasteray.com/articles/movies-similar-to-apocalypto'],
    // not ours
    ['https://obrazki.ai/cdn-cgi/image/width=480,height=270/x', 'https://obrazki.ai/cdn-cgi/image/width=480,height=270/x'],
    ['https://try.tasteray.com', 'https://try.tasteray.com'],
    ['#section', '#section'],
    ['/articlesfoo', '/articlesfoo'],
    ['/cssfoo/x', '/cssfoo/x'],
  ])('%s -> %s', (input, expected) => {
    expect(mapPublicUrl(input)).toBe(expected);
  });
});

describe('mapSrcset', () => {
  it('maps each candidate and leaves commas inside URLs alone', () => {
    expect(mapSrcset('/_astro/a.avif 480w, /_astro/b.avif 960w')).toBe('/articles/_astro/a.avif 480w, /articles/_astro/b.avif 960w');
    const cdn = 'https://obrazki.ai/cdn-cgi/image/width=480,height=270,quality=70/nb/x 480w, https://obrazki.ai/cdn-cgi/image/width=768,height=432/nb/x 768w';
    expect(mapSrcset(cdn)).toBe(cdn);
  });
});

describe('rewriteOriginText', () => {
  it('rewrites plain and JSON-escaped origin URLs and is idempotent', () => {
    const input = String.raw`{"a":"https://landing-farm.wondelai.workers.dev/tasteray.com/articles/x","b":"https:\/\/landing-farm.wondelai.workers.dev\/tasteray.com\/y","c":"https://landing-farm.wondelai.workers.dev/_astro/z.js"}`;
    const expected = String.raw`{"a":"https://www.tasteray.com/articles/x","b":"https:\/\/www.tasteray.com\/articles\/y","c":"https://www.tasteray.com/articles/_astro/z.js"}`;
    expect(rewriteOriginText(input)).toBe(expected);
    expect(rewriteOriginText(expected)).toBe(expected);
  });
});

describe('rewriteCss', () => {
  it('moves root-relative font and asset urls under /articles, quoted or not', () => {
    expect(rewriteCss("src: url('/fonts/a.woff2') format('woff2');src:url(/fonts/b.woff2)format(\"woff2\");background:url(data:image/png;base64,AAA=)")).toBe(
      "src: url('/articles/fonts/a.woff2') format('woff2');src:url(/articles/fonts/b.woff2)format(\"woff2\");background:url(data:image/png;base64,AAA=)",
    );
  });
});
