/**
 * TasteRay Articles Proxy Worker
 *
 * Cloudflare routes www.tasteray.com/articles* here. Requests map to
 * https://landing-farm.wondelai.workers.dev/tasteray.com/* (pages) or /_astro, /css, /fonts (assets);
 * responses are rewritten so everything appears under https://www.tasteray.com/articles.
 *
 * Policy lives in routes.ts (paths, redirects), headers.ts (headers, caching),
 * urls.ts and rewrite.ts (body rewriting).
 */
import { edgeCacheOptions, originRequestHeaders, publicResponseHeaders, wantsMarkdown } from './headers';
import { bodyKind, rewriteBody } from './rewrite';
import { ORIGIN_HOST, PUBLIC_BASE, route } from './routes';
import { mapPublicUrl } from './urls';

const NOT_FOUND = () =>
  new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' } });
    }

    const target = route(new URL(request.url));
    if (target.kind === 'not-found') {
      return NOT_FOUND();
    }
    if (target.kind === 'redirect') {
      return new Response(null, { status: 301, headers: { location: target.location, 'cache-control': 'public, max-age=3600' } });
    }

    const markdown = wantsMarkdown(request, target.originUrl);
    let origin: Response;
    try {
      origin = await fetch(target.originUrl, {
        method: request.method,
        headers: originRequestHeaders(request, markdown),
        redirect: 'manual',
        cf: edgeCacheOptions(target.asset, markdown),
      });
    } catch {
      return new Response('Bad gateway', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    }

    // Redirects stay redirects (never followed into a 200 at the old URL); Location moves into the public space.
    if (origin.status >= 300 && origin.status < 400 && origin.status !== 304) {
      const headers = publicResponseHeaders(origin.headers, { status: origin.status, asset: target.asset, rewritten: true, markdown });
      const location = origin.headers.get('location');
      if (location) {
        const resolved = new URL(location, target.originUrl);
        let mapped = mapPublicUrl(resolved.href);
        // Any other path on the origin host is a page path of the tenant.
        if (mapped.startsWith(ORIGIN_HOST)) {
          mapped = `${PUBLIC_BASE}${resolved.pathname}${resolved.search}${resolved.hash}`;
        }
        headers.set('location', mapped);
      }
      return new Response(null, { status: origin.status, headers });
    }

    const kind = bodyKind(origin.headers.get('content-type') ?? '');
    const rewritten = kind !== 'binary' && origin.body !== null;
    const headers = publicResponseHeaders(origin.headers, { status: origin.status, asset: target.asset, rewritten, markdown });
    const body = rewriteBody(new Response(origin.body, { status: origin.status, headers }), kind);
    return new Response(body.body, { status: origin.status, statusText: origin.statusText, headers });
  },
} satisfies ExportedHandler;
