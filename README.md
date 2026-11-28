# TasteRay Articles Proxy Worker

Cloudflare routes `www.tasteray.com/articles*` here. The Worker fetches
`https://landing-farm.wondelai.workers.dev/tasteray.com/*` (pages) or `/_astro`, `/css`, `/fonts` (assets)
and rewrites the response so it appears under `https://www.tasteray.com/articles`.

| Module | Owns |
|---|---|
| `src/routes.ts` | path mapping, trailing-slash redirects (index keeps `/articles/`, every other page is slash-free), tracking-param stripping |
| `src/headers.ts` | origin request allowlist (no Cookie), response headers, Cache-Control and edge-cache policy |
| `src/urls.ts`, `src/rewrite.ts` | URL rewriting: HTMLRewriter for HTML, streaming text rewrite for CSS/XML/JSON/JS/markdown |

Origin redirects stay redirects (`redirect: 'manual'`, `Location` mapped into the public space); origin 404/410 stay 404/410.

## Development

```bash
bun install
bun run test         # vitest on workerd (@cloudflare/vitest-plugin)
bun run typecheck
bun run lint         # oxlint with @cloudflare/oxlint-config (type-aware via tsrs); `bun run lint:fix` applies safe fixes
bun run verify       # lint, typecheck and test in parallel, as CI does
bunx wrangler dev --port 8791
bunx wrangler deploy --dry-run
```
