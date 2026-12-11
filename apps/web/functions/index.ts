import type { PagesFunction } from "@cloudflare/workers-types";
import { shouldServeMarkdown } from "./_accept";

const LINK_HEADER =
  '</.well-known/api-catalog>; rel="api-catalog", ' +
  '</about>; rel="service-doc", ' +
  '</.well-known/agent-skills/index.json>; rel="https://agentskills.io/rel/skills-index"';

const MARKDOWN = `# NobodyNamed

A cultural history of American baby names built on Social Security Administration birth records from 1880 to 2025.

## What This Site Does

Every name that has ever appeared in US birth records is classified by trend: rising, stable, declining, endangered, or extinct. Search any name to see where it peaked, when it fell, and how it compares to the current moment.

## APIs

All endpoints are public. No authentication required. Base URL: \`https://nobodynamed.com\`

### Search names
\`\`\`
GET /api/search?q={prefix}&limit=10
\`\`\`
Returns up to \`limit\` (1–25, default 10) autocomplete suggestions for names starting with \`prefix\` (minimum 2 characters).

### Full name timeseries
\`\`\`
GET /api/name/{name}
\`\`\`
Yearly birth counts 1880–2025 for the dominant sex (plus \`other\` when present), along with trend classification (rising/stable/declining/endangered/extinct), peak year, peak count, and decline metrics.

### Site metadata
\`\`\`
GET /api/meta
\`\`\`
Top-10 names per year, total births per year, year range.

### Collections
\`\`\`
GET /api/landing/{kind}
\`\`\`
Curated lists. \`kind\`: \`extinct\` | \`endangered\` | \`rising\` | \`comeback\`

### Birth year roster
\`\`\`
GET /api/year/{year}
\`\`\`
Top names for a given birth year (1880–2025).

## Name Classifications

| Status | Meaning |
|--------|---------|
| \`rising\` | Gaining share of total births |
| \`stable\` | Holding position with low variance |
| \`declining\` | Losing share, still in active use |
| \`endangered\` | Near-zero recent counts |
| \`extinct\` | Zero births in the most recent years on record |

## Data

- Source: U.S. Social Security Administration (public domain)
- Coverage: 1880–2025, ~100,000 unique name/sex pairs, ~1.9M data points
- SSA suppresses names with fewer than 5 births in a given year
- Updated annually (typically May)

## Machine-Readable Resources

- API catalog: https://nobodynamed.com/.well-known/api-catalog
- Agent skills: https://nobodynamed.com/.well-known/agent-skills/index.json
- MCP server card: https://nobodynamed.com/.well-known/mcp/server-card.json
- A2A agent card: https://nobodynamed.com/.well-known/agent-card.json
- About & methodology: https://nobodynamed.com/about

## Browser Tool Access (WebMCP)

When visiting https://nobodynamed.com/ in a WebMCP-capable browser, six tools are exposed via \`navigator.modelContext\`:
\`search_names\`, \`get_name_data\`, \`get_names_by_status\`, \`get_year_names\`, \`get_site_metadata\`, \`open_name_page\`.

## Agent Payments (x402)

\`\`\`
GET /api/premium/report/{name}
\`\`\`
Bundles trend classification, peak stats, yearly series for all sexes, and trajectory-similar names
(\`trajectoryMatches\`) in one call — the free \`/api/name/{name}\` endpoint returns trend classification and
series without similarity matching. Gated by the [x402 protocol](https://x402.org) (scheme \`exact\`, network
\`base-sepolia\`, $0.01 USDC): request without an \`X-PAYMENT\` header to receive HTTP 402 with payment
requirements, pay, and retry with the header set. Every other endpoint on this site remains free.

## Agent-to-Agent (A2A)

Agent Card: https://nobodynamed.com/.well-known/agent-card.json — declares a single \`JSONRPC\`
interface at \`POST /a2a\` implementing the A2A \`SendMessage\` method (a stateless lookup agent, not a
full task runner). Send a prefix to search (the default), or set \`message.metadata.skillId\` to
\`"name-lookup"\` for exact-name trend history instead.

## Bot Identification (Web Bot Auth)

Key directory: https://nobodynamed.com/.well-known/http-message-signatures-directory — publishes the
Ed25519 public key this site's outbound automated fetches (for example SSA data ingestion when run)
sign with, per the [IETF Web Bot Auth](https://datatracker.ietf.org/wg/webbotauth/about/) HTTP Message
Signatures protocol. Outbound requests carry \`Signature-Agent\`, \`Signature-Input\`, and \`Signature\`
headers covering \`@authority\` and \`signature-agent\`, verifiable against the published key.
`;

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  if (shouldServeMarkdown(ctx.request)) {
    const tokens = Math.ceil(MARKDOWN.length / 4);
    return new Response(MARKDOWN, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Vary": "Accept",
        "Link": LINK_HEADER,
        "x-markdown-tokens": String(tokens),
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  }

  const res = await ctx.env.ASSETS.fetch(ctx.request);
  const headers = new Headers(res.headers);
  headers.set("Link", LINK_HEADER);
  headers.set("Vary", "Accept");
  // `/` is served through this Function, so the `_headers` rule written for
  // `/index.html` never reaches it. Without an explicit value the homepage
  // ships `max-age=0, must-revalidate`, and the middleware's variant cache
  // (which requires `s-maxage`) declines to store it — so every visit pays a
  // Function invocation plus an ASSETS fetch for a document that only changes
  // on deploy. Mirrors the `/index.html` rule in public/_headers.
  if (res.ok) {
    headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};

export const onRequestHead: PagesFunction<Env> = async (ctx) => withoutBody(await onRequestGet(ctx));

function withoutBody(response: Response): Response {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
