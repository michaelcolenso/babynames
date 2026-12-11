// GET /name/:name/  → server-rendered HTML
//
// Replaces the 2 000+ pre-generated /name/<Name>/index.html pages from the
// legacy build pipeline. Hits D1, classifies, renders, sets long edge
// cache + stale-while-revalidate. The client app.js still hydrates the
// share-card buttons by reading the JSON we embed.

import {
  classify,
  enrichNameFromSeries,
  getMeta,
  getNameDiaspora,
  getNameDiscoveryClusters,
  getNameEnrichmentBundle,
  getNameRankForYear,
  getNameStrongholds,
  getNameWithSeries,
  getShadowName,
  getTopNamesForYear,
  getYearTotalsForYears,
  isIndexableName,
  listRelatedNames,
  META_KEYS,
  pageShell,
  renderFullPage,
  type NameRecord,
  type Sex,
} from "@nv/shared";
import type { PagesFunction } from "@cloudflare/workers-types";
import { safeDecodeURIComponent } from "../../_params";

export const onRequestGet: PagesFunction<Env, "name"> = async (ctx) => {
  const raw = ctx.params.name;
  if (typeof raw !== "string" || !raw) return notFound("missing name");

  const decoded = safeDecodeURIComponent(raw);
  if (decoded === null) return new Response("bad request", { status: 400 });

  // Guard against users pasting placeholder URLs like /name/:name/.
  // Treat these as malformed templates and send them to home.
  if (/^:[a-z][a-z0-9_-]*$/i.test(decoded)) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/",
        "Cache-Control": "public, s-maxage=300",
      },
    });
  }

  const reqUrl = new URL(ctx.request.url);
  const reqSexRaw = (reqUrl.searchParams.get("sex") ?? "").trim().toUpperCase();
  const reqSex: Sex | null = reqSexRaw === "M" || reqSexRaw === "F" ? reqSexRaw : null;

  const lower = decoded.toLowerCase();
  const [rows, ymStr, yMStr] = await Promise.all([
    getNameWithSeries(ctx.env.DB, lower),
    getMeta(ctx.env.DB, META_KEYS.minYear),
    getMeta(ctx.env.DB, META_KEYS.maxYear),
  ]);

  if (!rows.length) {
    return new Response(renderNotFoundPage(decoded), {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        "X-Robots-Tag": "noindex",
      },
    });
  }

  // Redirect to the canonical URL (correct casing + trailing slash) in a
  // single hop. The middleware deliberately skips trailing-slash redirects
  // for /name/<x> so lowercase requests don't bounce twice.
  const canonicalName = rows[0]!.row.name;
  const requestPath = reqUrl.pathname;
  if (canonicalName !== decoded || !requestPath.endsWith("/")) {
    const tail = reqSex ? `?sex=${reqSex}` : "";
    return new Response(null, {
      status: 301,
      headers: {
        Location: `/name/${encodeURIComponent(canonicalName)}/${tail}`,
        "Cache-Control": "public, s-maxage=86400",
      },
    });
  }

  const ym = Number(ymStr ?? rows[0]!.row.first_year);
  const yM = Number(yMStr ?? rows[0]!.row.last_year);

  const bySex = new Map<Sex, NameRecord>();
  for (const r of rows) {
    const series: Record<number, number> = {};
    for (const p of r.series) series[p.year] = p.count;
    bySex.set(r.row.sex, {
      name: r.row.name,
      sex: r.row.sex,
      ym,
      yM,
      series,
    });
  }
  const m = bySex.get("M");
  const f = bySex.get("F");
  const total = (rec: NameRecord | undefined) => (rec ? Object.values(rec.series).reduce((a, b) => a + b, 0) : 0);
  const dominant = total(m) >= total(f) ? (m ?? f!) : (f ?? m!);
  const primary = reqSex && bySex.has(reqSex) ? bySex.get(reqSex)! : dominant;
  const other = primary.sex === "M" ? f : m;

  const record: NameRecord = {
    ...primary,
    other: other ? { sex: other.sex, series: other.series } : undefined,
  };
  const cls = classify({ series: record.series, yM: record.yM })!;
  const primaryRow = rows.find((r) => r.row.sex === primary.sex) ?? rows[0]!;
  const enrichment = enrichNameFromSeries(primaryRow.row.name, primaryRow.row.sex, primaryRow.series, record.yM);
  const [relatedNames, discovery, peerNames, yearTotals, enrichmentBundle, diaspora, strongholds, hasShadow, latestRank] = await Promise.all([
    listRelatedNames(ctx.env.DB, lower, primaryRow.row.sex, primaryRow.row.status, primaryRow.row.peak_year, 6),
    getNameDiscoveryClusters(ctx.env.DB, {
      currentNameLower: lower,
      sex: primaryRow.row.sex,
      status: primaryRow.row.status,
      peakYear: primaryRow.row.peak_year,
      totalCount: primaryRow.row.total_count,
    }),
    getTopNamesForYear(ctx.env.DB, cls.peakYear, 5).catch(() => []),
    getYearTotalsForYears(ctx.env.DB, primaryRow.row.sex, [cls.peakYear, record.yM]).catch(() => []),
    getNameEnrichmentBundle(ctx.env.DB, lower, primaryRow.row.sex).catch(() => null),
    getNameDiaspora(ctx.env.DB, lower, primaryRow.row.sex).catch(() => null),
    getNameStrongholds(ctx.env.DB, lower, primaryRow.row.sex).catch(() => []),
    // The explore nav links to /shadow/<name>/<yM>/ — only render that link
    // when a shadow match actually exists, so a stale/empty
    // name_shadow_matches table never surfaces a sitewide 404 link.
    getShadowName(ctx.env.DB, lower, record.yM, record.yM - 50, primaryRow.row.sex)
      .then((m) => m !== null)
      .catch(() => false),
    getNameRankForYear(ctx.env.DB, record.name, primaryRow.row.sex, record.yM).catch(() => null),
  ]);
  const canonical = `${reqUrl.origin}/name/${encodeURIComponent(record.name)}/`;
  const indexable = isIndexableName(rows.map((r) => r.row));
  const nonDominantSex = primary.sex !== dominant.sex;
  const noindex = !indexable || nonDominantSex;

  const html = renderFullPage(record, cls, {
    canonical,
    relatedNames,
    discovery,
    peerNames,
    yearTotals,
    enrichmentSnippet: enrichment?.snippet,
    enrichment: enrichmentBundle ?? undefined,
    diaspora: diaspora ?? undefined,
    strongholds,
    affiliateTag: ctx.env.AMAZON_ASSOCIATES_TAG,
    hasShadow,
    latestRank,
    dominantSex: dominant.sex,
    noindex,
  });
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
      Link: `<${canonical}>; rel="canonical"`,
      ...(noindex ? { "X-Robots-Tag": "noindex, follow" } : {}),
    },
  });
};

export const onRequestHead: PagesFunction<Env, "name"> = async (ctx) => withoutBody(await onRequestGet(ctx));

function notFound(msg: string): Response {
  return new Response(msg, { status: 404 });
}

function withoutBody(response: Response): Response {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function renderNotFoundPage(name: string): string {
  const safe = name.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);
  return pageShell({
    title: `${safe} — not found | NobodyNamed`,
    description: "That name is not in the SSA file. It may have been given to fewer than five babies a year, recorded with another spelling, or never issued through the baby-name dataset.",
    canonical: `https://nobodynamed.com/name/${encodeURIComponent(name)}/`,
    headExtras: '<meta name="robots" content="noindex">',
    body: `
<div class="report">
  <div class="section-label">404</div>
  <h1>${safe}</h1>
  <p class="lede">That name is not in the SSA file. It may have been given to fewer than five babies a year, recorded with another spelling, or never issued through the baby-name dataset.</p>
  <p><a href="/">Try another name</a>.</p>
</div>
`,
    footerVariant: "full",
  });
}
