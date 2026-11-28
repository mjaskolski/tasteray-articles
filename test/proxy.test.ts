import { afterEach, describe, expect, it, vi } from 'vitest';
import articleHead from './fixtures/origin-article-head.html?raw';
import articleJsonLd from './fixtures/origin-article-jsonld.html?raw';
import articleBodyBits from './fixtures/origin-article-body-bits.html?raw';
import runtimeConfig from './fixtures/origin-article-runtime-config.html?raw';
import sitemapIndex from './fixtures/origin-sitemap-index.xml?raw';
import siteCss from './fixtures/origin-site.css.txt?raw';
import fontFaces from './fixtures/origin-footer-fontfaces.css.txt?raw';
import { fakeOrigin, get, html } from './helpers';

afterEach(() => vi.restoreAllMocks());

// Header values copied from the live capture in test/fixtures/origin-article.headers.
const ORIGIN_PAGE_HEADERS = {
  'content-type': 'text/html',
  'cache-control': 'public, max-age=420, s-maxage=4200, stale-while-revalidate=86400',
  link: '<https://obrazki.ai>; rel=preconnect; crossorigin, </css/sites/tasteray.com.css>; rel=preload; as=style, <https://www.tasteray.com/articles/movies-similar-to-apocalypto.md>; rel="alternate"; type="text/markdown"; title="Markdown"',
};

describe('workerd', () => {
  it('runs on the Workers runtime', () => {
    expect(navigator.userAgent).toBe('Cloudflare-Workers');
  });
});

describe('paths and status codes', () => {
  it('answers 404 for anything outside /articles instead of echoing 200', async () => {
    const calls = fakeOrigin(() => html(''));
    const res = await get('/pricing');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await res.text()).toBe('Not found');
    expect(calls).toHaveLength(0);
  });

  it('301s /articles to /articles/ and a slugged URL to its slash-free form, without calling the origin', async () => {
    const calls = fakeOrigin(() => html(''));
    const index = await get('/articles?x=1');
    expect([index.status, index.headers.get('location')]).toEqual([301, 'https://www.tasteray.com/articles/?x=1']);
    const page = await get('/articles/movies-similar-to-apocalypto/');
    expect([page.status, page.headers.get('location')]).toEqual([301, 'https://www.tasteray.com/articles/movies-similar-to-apocalypto']);
    expect(calls).toHaveLength(0);
  });

  it('passes origin 404 and 410 through with their status', async () => {
    fakeOrigin((url) => new Response('gone', { status: url.endsWith('/old') ? 410 : 404, headers: { 'content-type': 'text/html', 'cache-control': 'no-store' } }));
    expect((await get('/articles/old')).status).toBe(410);
    const missing = await get('/articles/nonexistent-xyz');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-store');
  });

  it('never caches a 5xx and answers 502 when the origin is unreachable', async () => {
    const calls = fakeOrigin(() => new Response('boom', { status: 503, headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=600' } }));
    const res = await get('/articles/x');
    expect([res.status, res.headers.get('cache-control')]).toEqual([503, 'private, no-store']);
    // the edge must not store origin errors or redirects either
    expect(calls[0].init.cf).toMatchObject({ cacheEverything: true, cacheTtlByStatus: { '300-599': -1 } });
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'));
    expect((await get('/articles/x')).status).toBe(502);
  });

  it('rejects methods other than GET and HEAD', async () => {
    const calls = fakeOrigin(() => html(''));
    const res = await get('/articles/x', {}, 'POST');
    expect([res.status, res.headers.get('allow')]).toEqual([405, 'GET, HEAD']);
    expect(calls).toHaveLength(0);
  });
});

describe('redirects', () => {
  it('keeps an origin 301 a 301 and moves its Location into the public space', async () => {
    const calls = fakeOrigin(() => new Response(null, { status: 301, headers: { location: 'https://www.tasteray.com/articles/sitemap-index.xml', 'cache-control': 'no-store' } }));
    const res = await get('/articles/sitemap.xml');
    expect([res.status, res.headers.get('location')]).toEqual([301, 'https://www.tasteray.com/articles/sitemap-index.xml']);
    expect(calls[0].init.redirect).toBe('manual');
    expect(calls[0].url).toBe('https://landing-farm.wondelai.workers.dev/tasteray.com/sitemap.xml');
  });

  it.each([
    ['https://landing-farm.wondelai.workers.dev/tasteray.com/new-slug', 'https://www.tasteray.com/articles/new-slug'],
    ['/tasteray.com/new-slug', 'https://www.tasteray.com/articles/new-slug'],
    ['/new-slug', 'https://www.tasteray.com/articles/new-slug'],
  ])('Location %s', async (location, expected) => {
    fakeOrigin(() => new Response(null, { status: 302, headers: { location } }));
    const res = await get('/articles/old-slug');
    expect([res.status, res.headers.get('location')]).toEqual([302, expected]);
  });
});

describe('request headers', () => {
  it('forwards only what the origin needs and never cookies', async () => {
    const calls = fakeOrigin(() => html('<html></html>', ORIGIN_PAGE_HEADERS));
    await get('/articles/x', {
      cookie: '__session=eyJ.secret; __client_uat=1',
      authorization: 'Bearer abc',
      'user-agent': 'Googlebot/2.1',
      accept: 'text/html,application/xhtml+xml',
      'accept-language': 'de',
      'cf-connecting-ip': '203.0.113.9',
      'x-forwarded-for': '203.0.113.9',
      'if-none-match': 'W/"a3bc0"',
    });
    expect([...calls[0].headers.entries()].sort(([a], [b]) => a.localeCompare(b))).toEqual([
      ['accept', '*/*'],
      ['if-none-match', 'W/"a3bc0"'],
      ['user-agent', 'Googlebot/2.1'],
    ]);
  });

  it('negotiates markdown without sharing the HTML cache entry', async () => {
    const calls = fakeOrigin(() => new Response('# t', { headers: { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept' } }));
    const res = await get('/articles/x', { accept: 'text/markdown, text/html;q=0.5' });
    expect(calls[0].headers.get('accept')).toBe('text/markdown');
    expect(calls[0].init.cf).toEqual({ cacheEverything: false });
    expect(res.headers.get('vary')).toBe('Accept');
  });
});

describe('HTML rewriting (real origin fragments)', () => {
  it('keeps canonical and og:url at the public URL, points assets under /articles and injects the app banner meta first', async () => {
    fakeOrigin(() => html(articleHead, ORIGIN_PAGE_HEADERS));
    const res = await get('/articles/movies-similar-to-apocalypto');
    const body = await res.text();
    expect(body).toContain('<link rel="canonical" href="https://www.tasteray.com/articles/movies-similar-to-apocalypto">');
    expect(body).toContain('<meta property="og:url" content="https://www.tasteray.com/articles/movies-similar-to-apocalypto">');
    expect(body).toContain('<link rel="stylesheet" href="/articles/css/sites/tasteray.com.css">');
    expect(body).toContain('<link rel="preload" href="/articles/css/sites/tasteray.com.css" as="style">');
    expect(body).toContain('<link rel="preload" href="/articles/fonts/figtree-latin.woff2" as="font" type="font/woff2" crossorigin>');
    expect(body).toContain('<link rel="stylesheet" href="/articles/_astro/FooterAstro.DP133kqb.css">');
    expect(body).toContain('<link rel="icon" type="image/png" sizes="32x32" href="/articles/favicon-32x32.png">');
    expect(body).toMatch(/<head>\s*<meta name="apple-itunes-app" content="app-id=6740782640"><!-- Charset MUST be first/);
    // image CDN URLs (with commas in the path) are untouched
    expect(body).toContain('imagesrcset="https://obrazki.ai/cdn-cgi/image/width=480,height=270,quality=70,format=auto,fit=cover/nb/movies-similar-to-apocalypto--');
    expect(body).not.toContain('landing-farm');
  });

  it('points nav links straight at the canonical index and module scripts under /articles', async () => {
    fakeOrigin(() => html(articleBodyBits, ORIGIN_PAGE_HEADERS));
    const body = await (await get('/articles/x')).text();
    expect(body).toBe(
      '<body><a href="/articles/" class="flex items-center gap-3 group select-none" data-ui="brand">' +
        '<a href="/articles/" class="inline-flex items-center gap-3 group mobile-menu-link select-none" data-ui="brand">' +
        '<a data-slot="breadcrumb-link" class="hover:text-foreground transition-colors" href="/articles/">' +
        '<script type="module" src="/articles/_astro/NavigationAstro.astro_astro_type_script_index_0_lang.g5E7JD4O.js"></script>' +
        '<script type="module" src="/articles/_astro/ArticleShareAstro.astro_astro_type_script_index_0_lang.D3T3rMkz.js"></script></body>',
    );
  });

  it('leaves JSON-LD and the PostHog/consent runtime config byte-identical when the origin already speaks public URLs', async () => {
    fakeOrigin(() => html(articleJsonLd + runtimeConfig, ORIGIN_PAGE_HEADERS));
    const body = await (await get('/articles/x')).text();
    expect(body).toBe(articleJsonLd + runtimeConfig);
    const config = JSON.parse(/id="lf-runtime-config">([\s\S]*?)<\/script>/.exec(body)![1]);
    expect(config.posthog.posthogHost).toBe('https://us.i.posthog.com');
    expect(config.consent.gtmId).toBe('GTM-PJGBC7KZ');
  });

  it('rewrites origin-host URLs if the origin ever leaks them (hand-written)', async () => {
    const leaky =
      '<html><head><link rel="canonical" href="https://landing-farm.wondelai.workers.dev/tasteray.com/articles/a">' +
      '<link rel="alternate" hreflang="en" href="//landing-farm.wondelai.workers.dev/tasteray.com/a">' +
      '<meta property="og:url" content="https://landing-farm.wondelai.workers.dev/tasteray.com/a">' +
      '<meta name="description" content="https://landing-farm.wondelai.workers.dev/tasteray.com is text, not a URL attribute we touch">' +
      '<script src="https://landing-farm.wondelai.workers.dev/_astro/p.js"></script>' +
      '<img srcset="/_astro/a.avif 480w, /_astro/b.avif 960w" src="/tasteray.com/articles/i.png">' +
      '<form action="/tasteray.com/search"></form>' +
      String.raw`<script type="application/ld+json">{"url":"https://landing-farm.wondelai.workers.dev/tasteray.com/a","@id":"https:\/\/landing-farm.wondelai.workers.dev\/tasteray.com\/a#article"}</script>` +
      '</head></html>';
    fakeOrigin(() => html(leaky));
    const body = await (await get('/articles/a')).text();
    expect(body).toBe(
      '<html><head><meta name="apple-itunes-app" content="app-id=6740782640">' +
        '<link rel="canonical" href="https://www.tasteray.com/articles/a">' +
        '<link rel="alternate" hreflang="en" href="https://www.tasteray.com/articles/a">' +
        '<meta property="og:url" content="https://www.tasteray.com/articles/a">' +
        '<meta name="description" content="https://landing-farm.wondelai.workers.dev/tasteray.com is text, not a URL attribute we touch">' +
        '<script src="/articles/_astro/p.js"></script>' +
        '<img srcset="/articles/_astro/a.avif 480w, /articles/_astro/b.avif 960w" src="/articles/i.png">' +
        '<form action="/articles/search"></form>' +
        String.raw`<script type="application/ld+json">{"url":"https://www.tasteray.com/articles/a","@id":"https:\/\/www.tasteray.com\/articles\/a#article"}</script>` +
        '</head></html>',
    );
  });

  it('rewrites root-relative targets in the Link header so preloads stop 404ing on the main site', async () => {
    fakeOrigin(() => html('<html></html>', ORIGIN_PAGE_HEADERS));
    const res = await get('/articles/movies-similar-to-apocalypto');
    expect(res.headers.get('link')).toBe(
      '<https://obrazki.ai>; rel=preconnect; crossorigin, </articles/css/sites/tasteray.com.css>; rel=preload; as=style, <https://www.tasteray.com/articles/movies-similar-to-apocalypto.md>; rel="alternate"; type="text/markdown"; title="Markdown"',
    );
  });

  it('propagates X-Robots-Tag from the origin', async () => {
    fakeOrigin(() => html('<html></html>', { 'x-robots-tag': 'noindex' }));
    expect((await get('/articles/x')).headers.get('x-robots-tag')).toBe('noindex');
  });
});

describe('non-HTML bodies', () => {
  it('passes the real sitemap index through and rewrites leaked origin hosts in XML', async () => {
    fakeOrigin(() => new Response(sitemapIndex, { headers: { 'content-type': 'application/xml', 'cache-control': 'public, max-age=86400, s-maxage=86400' } }));
    expect(await (await get('/articles/sitemap-index.xml')).text()).toBe(sitemapIndex);

    const leaky = '<urlset><url><loc>https://landing-farm.wondelai.workers.dev/tasteray.com/a</loc></url></urlset>';
    vi.restoreAllMocks();
    fakeOrigin(() => new Response(leaky, { headers: { 'content-type': 'application/xml' } }));
    expect(await (await get('/articles/sitemap-articles.xml')).text()).toBe('<urlset><url><loc>https://www.tasteray.com/articles/a</loc></url></urlset>');
  });

  it('catches an origin URL split across two chunks', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('<loc>https://landing-farm.wond'));
        controller.enqueue(encoder.encode('elai.workers.dev/tasteray.com/a</loc>'));
        controller.close();
      },
    });
    fakeOrigin(() => new Response(stream, { headers: { 'content-type': 'application/xml' } }));
    expect(await (await get('/articles/sitemap-articles.xml')).text()).toBe('<loc>https://www.tasteray.com/articles/a</loc>');
  });

  it('does not double /articles when a chunk boundary falls right after the tenant host', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('<loc>https://landing-farm.wondelai.workers.dev/tasteray.com'));
        controller.enqueue(encoder.encode('/articles/x</loc>'));
        controller.close();
      },
    });
    fakeOrigin(() => new Response(stream, { headers: { 'content-type': 'application/xml' } }));
    expect(await (await get('/articles/sitemap-articles.xml')).text()).toBe('<loc>https://www.tasteray.com/articles/x</loc>');
  });

  it('moves font urls in CSS under /articles (they 404 on the main site otherwise)', async () => {
    fakeOrigin(() => new Response(siteCss, { headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=0, must-revalidate' } }));
    const css = await (await get('/articles/css/sites/tasteray.com.css')).text();
    expect(css).toContain("src: url('/articles/fonts/fraunces-latin.woff2') format('woff2');");
    expect(css).toContain("src: url('/articles/fonts/figtree-latin-ext.woff2') format('woff2');");
    expect(css).not.toMatch(/url\('\/fonts\//);

    vi.restoreAllMocks();
    fakeOrigin(() => new Response(fontFaces, { headers: { 'content-type': 'text/css' } }));
    const footer = await (await get('/articles/_astro/FooterAstro.DP133kqb.css')).text();
    expect(footer).toContain('src:url(/articles/fonts/manrope-latin.woff2)format("woff2")');
  });

  it('streams binaries untouched with their validators and answers conditional requests with 304', async () => {
    const bytes = new Uint8Array([0, 255, 128, 10, 13, 0xef, 0xbb]);
    const calls = fakeOrigin((_u) => new Response(bytes, { headers: { 'content-type': 'font/woff2', etag: '"abc"', 'last-modified': 'Mon, 02 Nov 2026 10:00:00 GMT' } }));
    const res = await get('/articles/fonts/figtree-latin.woff2');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    expect(res.headers.get('etag')).toBe('"abc"');
    expect(res.headers.get('last-modified')).toBe('Mon, 02 Nov 2026 10:00:00 GMT');

    vi.restoreAllMocks();
    const calls2 = fakeOrigin(() => new Response(null, { status: 304, headers: { etag: '"abc"', 'cache-control': 'public, max-age=0, must-revalidate' } }));
    const cond = await get('/articles/fonts/figtree-latin.woff2', { 'if-none-match': '"abc"' });
    expect([cond.status, cond.headers.get('etag')]).toEqual([304, '"abc"']);
    // the 304 must keep the font's 7-day lifetime, or the browser overwrites it with max-age=0
    expect(cond.headers.get('cache-control')).toBe('public, max-age=604800, stale-while-revalidate=2592000');
    expect(calls2[0].headers.get('if-none-match')).toBe('"abc"');
    expect(calls).toHaveLength(1);
  });

  it('drops validators from rewritten bodies, because they describe the origin bytes', async () => {
    fakeOrigin(() => new Response('# md', { headers: { 'content-type': 'text/plain; charset=utf-8', etag: 'W/"a3bc0-25e150292cd7cc05"', 'x-robots-tag': 'noindex' } }));
    const res = await get('/articles/llms.txt');
    expect(res.headers.get('etag')).toBeNull();
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });
});

describe('cookies and caching', () => {
  it('strips Set-Cookie and refuses to let the response be stored', async () => {
    fakeOrigin(() => html('<html></html>', { 'set-cookie': 'sid=1; Domain=workers.dev', 'cache-control': 'public, s-maxage=4200' }));
    const res = await get('/articles/x');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('keeps the origin Cache-Control on pages and gives them an edge cache', async () => {
    const calls = fakeOrigin(() => html('<html></html>', ORIGIN_PAGE_HEADERS));
    const res = await get('/articles/x?utm_source=newsletter');
    expect(res.headers.get('cache-control')).toBe('public, max-age=420, s-maxage=4200, stale-while-revalidate=86400');
    expect(calls[0].url).toBe('https://landing-farm.wondelai.workers.dev/tasteray.com/x');
    expect(calls[0].init.cf).toEqual({ cacheEverything: true, cacheTtlByStatus: { '300-599': -1 } });
  });

  it('falls back to a short TTL with stale-while-revalidate when the origin sends none', async () => {
    fakeOrigin(() => html('<html></html>'));
    expect((await get('/articles/x')).headers.get('cache-control')).toBe('public, max-age=300, s-maxage=600, stale-while-revalidate=86400');
  });

  it('caches hashed assets for a year, replaces must-revalidate on css and fonts, and never stores errors', async () => {
    const calls = fakeOrigin((url) =>
      url.includes('/_astro/')
        ? new Response('x', { headers: { 'content-type': 'text/javascript' } })
        : new Response('x', { headers: { 'content-type': url.includes('/css/') ? 'text/css' : 'font/woff2', 'cache-control': 'public, max-age=0, must-revalidate' } }),
    );
    const js = await get('/articles/_astro/page.DHf85uEI.js');
    expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(calls[0].init.cf).toEqual({ cacheEverything: true, cacheTtlByStatus: { '200-299': 31_536_000, '300-599': -1 } });

    const css = await get('/articles/css/sites/tasteray.com.css');
    expect(css.headers.get('cache-control')).toBe('public, max-age=3600, stale-while-revalidate=86400');
    expect(calls[1].init.cf).toEqual({ cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '300-599': -1 } });

    const font = await get('/articles/fonts/figtree-latin.woff2');
    expect(font.headers.get('cache-control')).toBe('public, max-age=604800, stale-while-revalidate=2592000');
  });

  it('keeps the origin immutable header on hashed assets', async () => {
    fakeOrigin(() => new Response('x', { headers: { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=31536000, immutable' } }));
    expect((await get('/articles/_astro/page.DHf85uEI.js')).headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });
});
