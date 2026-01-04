/**
 * TasteRay Articles Proxy Worker
 * 
 * Rewrites /articles* requests to https://landing-farm.wondelai.workers.dev/tasteray.com*
 * Static assets are rewritten in HTML to use /articles/_astro/*, /articles/css/*, etc.
 * so they route through this worker.
 */

const ORIGIN_HOST = 'https://landing-farm.wondelai.workers.dev';
const ORIGIN_BASE = `${ORIGIN_HOST}/tasteray.com`;
const TARGET_BASE = 'https://www.tasteray.com/articles';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    
    let originUrl: string;
    
    // Handle /articles/_astro/* paths (static assets proxied via /articles prefix)
    if (url.pathname.startsWith('/articles/_astro/')) {
      const assetPath = url.pathname.slice('/articles'.length); // Remove /articles prefix
      originUrl = `${ORIGIN_HOST}${assetPath}${url.search}`;
    }
    // Handle /articles/css/* paths (site-specific stylesheets proxied via /articles prefix)
    else if (url.pathname.startsWith('/articles/css/')) {
      const assetPath = url.pathname.slice('/articles'.length); // Remove /articles prefix
      originUrl = `${ORIGIN_HOST}${assetPath}${url.search}`;
    }
    // Handle /articles/favicon.svg
    else if (url.pathname === '/articles/favicon.svg') {
      originUrl = `${ORIGIN_HOST}/favicon.svg${url.search}`;
    }
    // Handle /articles* paths (main content pages)
    else if (url.pathname.startsWith('/articles')) {
      // /articles -> https://landing-farm.wondelai.workers.dev/tasteray.com
      // /articles/foo -> https://landing-farm.wondelai.workers.dev/tasteray.com/foo
      const pathAfterArticle = url.pathname.slice('/articles'.length);
      originUrl = `${ORIGIN_BASE}${pathAfterArticle}${url.search}`;
    }
    else {
      return new Response(request.url, { status: 200, headers: { 'content-type': 'text/plain' } });
    }

    // Fetch from the origin
    const originRequest = new Request(originUrl, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: 'follow',
    });

    const response = await fetch(originRequest);
    
    // Get content type to determine if we should rewrite content
    const contentType = response.headers.get('content-type') || '';
    const isTextContent = 
      contentType.includes('text/html') ||
      contentType.includes('text/css') ||
      contentType.includes('application/javascript') ||
      contentType.includes('application/json') ||
      contentType.includes('text/javascript');

    if (!isTextContent) {
      // For binary content (images, fonts, etc.), pass through as-is
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: rewriteHeaders(response.headers),
      });
    }

    // For text content, rewrite URLs
    let body = await response.text();

    // Replace all occurrences of the origin URL with the target URL
    body = rewriteUrls(body);

    // Inject Apple iTunes app meta tag into HTML head
    if (contentType.includes('text/html')) {
      body = injectHeadTags(body);
    }

    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: rewriteHeaders(response.headers),
    });
  },
} satisfies ExportedHandler<Env>;

/**
 * Inject additional tags into the HTML head
 */
function injectHeadTags(content: string): string {
  const metaTag = '<meta name="apple-itunes-app" content="app-id=6740782640">';

  // Insert after opening <head> tag
  return content.replace(/<head([^>]*)>/i, `<head$1>\n    ${metaTag}`);
}

/**
 * Rewrite URLs in the response body
 */
function rewriteUrls(content: string): string {
  // Replace the full origin URL with the target URL
  // Handle both with and without trailing content
  content = content.replaceAll(
    'https://landing-farm.wondelai.workers.dev/tasteray.com',
    'https://www.tasteray.com/articles'
  );
  
  // Also handle protocol-relative URLs
  content = content.replaceAll(
    '//landing-farm.wondelai.workers.dev/tasteray.com',
    '//www.tasteray.com/articles'
  );

  // Rewrite /_astro/ URLs to use /articles/_astro/ so they route through this worker
  content = content.replaceAll(
    'https://landing-farm.wondelai.workers.dev/_astro/',
    '/articles/_astro/'
  );
  
  content = content.replaceAll(
    '//landing-farm.wondelai.workers.dev/_astro/',
    '/articles/_astro/'
  );

  // Also handle relative /_astro/ references
  content = content.replaceAll(
    '"/_astro/',
    '"/articles/_astro/'
  );
  
  content = content.replaceAll(
    "'/_astro/",
    "'/articles/_astro/"
  );

  // Rewrite /css/ URLs to use /articles/css/
  content = content.replaceAll(
    'https://landing-farm.wondelai.workers.dev/css/',
    '/articles/css/'
  );
  
  content = content.replaceAll(
    '//landing-farm.wondelai.workers.dev/css/',
    '/articles/css/'
  );

  content = content.replaceAll(
    '"/css/',
    '"/articles/css/'
  );
  
  content = content.replaceAll(
    "'/css/",
    "'/articles/css/"
  );

  // Rewrite /favicon.svg to /articles/favicon.svg
  content = content.replaceAll(
    '"/favicon.svg"',
    '"/articles/favicon.svg"'
  );
  
  content = content.replaceAll(
    "'/favicon.svg'",
    "'/articles/favicon.svg'"
  );

  // Rewrite relative /tasteray.com/articles paths to /articles
  // This handles links generated by the origin that use the virtual folder path
  // Must do the more specific replacement first to avoid double /articles/articles
  content = content.replaceAll(
    '"/tasteray.com/articles/',
    '"/articles/'
  );
  
  content = content.replaceAll(
    "'/tasteray.com/articles/",
    "'/articles/"
  );

  content = content.replaceAll(
    '"/tasteray.com/articles"',
    '"/articles"'
  );
  
  content = content.replaceAll(
    "'/tasteray.com/articles'",
    "'/articles'"
  );

  // Also handle /tasteray.com without /articles suffix (for other site pages)
  content = content.replaceAll(
    '"/tasteray.com"',
    '"/articles"'
  );
  
  content = content.replaceAll(
    "'/tasteray.com'",
    "'/articles'"
  );

  return content;
}

/**
 * Rewrite response headers, removing problematic headers
 */
function rewriteHeaders(headers: Headers): Headers {
  const newHeaders = new Headers(headers);
  
  // Remove headers that might cause issues with proxying
  newHeaders.delete('content-encoding');
  newHeaders.delete('content-length');
  newHeaders.delete('transfer-encoding');
  
  // Remove CSP headers that might block our rewritten URLs
  // Optionally keep them if you want stricter security
  // newHeaders.delete('content-security-policy');
  
  return newHeaders;
}

interface Env {
  // Add environment bindings here if needed
}

