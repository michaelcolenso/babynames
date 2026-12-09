// GET /api/decades-summary
// Top names per calendar decade for the homepage tapestry.
// Returns one entry per decade, each containing the top 5 names overall
// (coed) plus decoded spark blobs for rendering trend lines.
//
// Pre-computed at ingest into viz_payloads (packages/shared/src/viz-payloads.ts)
// and read here as a single row, falling back to live computation if no payload
// has been published for the current data_version.

import { getMeta, getVizPayload, META_KEYS, type DecadesSummaryResponse } from "@nv/shared";
import type { PagesFunction } from "@cloudflare/workers-types";

export const onRequestGet: PagesFunction<Env> = async (ctx) => {
  const [yMStr, ymStr, dataVersion] = await Promise.all([
    getMeta(ctx.env.DB, META_KEYS.maxYear),
    getMeta(ctx.env.DB, META_KEYS.minYear),
    getMeta(ctx.env.DB, META_KEYS.dataVersion),
  ]);

  const yM = Number(yMStr ?? 0);
  const ym = Number(ymStr ?? 1880);

  const cache = caches.default;
  const cacheKey = new Request(`https://internal/decades-summary/${dataVersion ?? "v0"}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const body = await getVizPayload<DecadesSummaryResponse>(
    ctx.env.DB,
    "decades-summary",
    dataVersion ?? "",
    ym,
    yM,
  );

  const response = Response.json(body, {
    headers: {
      "Cache-Control": "public, s-maxage=604800, stale-while-revalidate=86400",
      "Content-Type": "application/json; charset=utf-8",
    },
  });

  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
};
