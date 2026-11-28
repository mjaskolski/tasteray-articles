/**
 * Response body rewriting. Everything streams: HTML through HTMLRewriter, other text through a
 * TransformStream that carries a short overlap between chunks so a URL split across chunks is still caught.
 */
import { mapPublicUrl, mapSrcset, rewriteCss, rewriteOriginText } from './urls';

const APPLE_ITUNES_META = '<meta name="apple-itunes-app" content="app-id=6740782640">';

function mapAttribute(attribute: string, map: (value: string) => string) {
  return {
    element(element: Element) {
      const value = element.getAttribute(attribute);
      if (value === null) {
        return;
      }
      const mapped = map(value);
      if (mapped !== value) {
        element.setAttribute(attribute, mapped);
      }
    },
  };
}

/** Inline JSON (JSON-LD, lf-runtime-config): collect the text node, rewrite it once, emit it raw. */
function rewriteInlineScript() {
  let buffer = '';
  return {
    text(chunk: Text) {
      buffer += chunk.text;
      if (!chunk.lastInTextNode) {
        chunk.remove();
        return;
      }
      const rewritten = rewriteOriginText(buffer);
      buffer = '';
      chunk.replace(rewritten, { html: true });
    },
  };
}

export function rewriteHtml(response: Response): Response {
  const rewriter = new HTMLRewriter()
    .on('head', { element: (head) => void head.prepend(APPLE_ITUNES_META, { html: true }) })
    .on('a[href], link[href], area[href], base[href]', mapAttribute('href', mapPublicUrl))
    .on('script[src], img[src], source[src], iframe[src], video[src], audio[src], track[src], embed[src]', mapAttribute('src', mapPublicUrl))
    .on('video[poster]', mapAttribute('poster', mapPublicUrl))
    .on('img[srcset], source[srcset]', mapAttribute('srcset', mapSrcset))
    .on('link[imagesrcset]', mapAttribute('imagesrcset', mapSrcset))
    .on('form[action]', mapAttribute('action', mapPublicUrl))
    .on('meta[property^="og:"], meta[name^="twitter:"], meta[itemprop]', mapAttribute('content', mapPublicUrl))
    .on('[data-url]', mapAttribute('data-url', mapPublicUrl))
    .on('[data-href]', mapAttribute('data-href', mapPublicUrl))
    .on('[data-src]', mapAttribute('data-src', mapPublicUrl))
    .on('script[type="application/ld+json"]', rewriteInlineScript())
    .on('script#lf-runtime-config', rewriteInlineScript());
  return rewriter.transform(response);
}

/** Characters that end a URL in the texts we rewrite (XML, JSON, JS, CSS, markdown). */
const URL_END = /[\s"'<>()]/g;
const MAX_CARRY = 8192;

/**
 * Rewrites a text stream chunk by chunk. Only text up to the last URL-ending character is rewritten and emitted;
 * the remainder waits for the next chunk, so a URL split across chunks is matched whole, never half-rewritten.
 */
export function rewriteTextStream(body: ReadableStream, rewrite: (text: string) => string): ReadableStream<Uint8Array> {
  let carry = '';
  return body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(
      new TransformStream<string, string>({
        transform(chunk, controller) {
          const raw = carry + chunk;
          let cut = 0;
          for (const m of raw.matchAll(URL_END)) {
            cut = m.index + 1;
          }
          if (cut === 0 && raw.length > MAX_CARRY) {
            cut = raw.length;
          }
          controller.enqueue(rewrite(raw.slice(0, cut)));
          carry = raw.slice(cut);
        },
        flush(controller) {
          controller.enqueue(rewrite(carry));
        },
      }),
    )
    .pipeThrough(new TextEncoderStream());
}

export type BodyKind = 'html' | 'css' | 'text' | 'binary';

export function bodyKind(contentType: string): BodyKind {
  const type = contentType.toLowerCase();
  if (type.includes('text/html')) {
    return 'html';
  }
  if (type.includes('text/css')) {
    return 'css';
  }
  if (/(^|[\s;])(text\/|application\/(javascript|json|xml|rss\+xml|atom\+xml|ld\+json)|image\/svg)/.test(type) || type.includes('+json') || type.includes('+xml')) {
    return 'text';
  }
  return 'binary';
}

export function rewriteBody(response: Response, kind: BodyKind): Response {
  if (!response.body || kind === 'binary') {
    return response;
  }
  if (kind === 'html') {
    return rewriteHtml(response);
  }
  return new Response(rewriteTextStream(response.body, kind === 'css' ? rewriteCss : rewriteOriginText), response);
}
