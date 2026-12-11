// GET /api/peak-speed
// For each name with peak_year > first_year, how many years did it take to reach its peak?
// Grouped by debut decade — reveals the acceleration of the naming fashion cycle.
// A name that debuted in 1900 took ~30 years to peak; one debuting in 2000 took ~5.
//
// Pre-computed at ingest into viz_payloads (packages/shared/src/viz-payloads.ts)
// and read here as a single row, falling back to live computation if needed.

import { getMeta, getVizPayload, META_KEYS, type PeakSpeedResponse } from "@nv/shared";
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
  const cacheKey = new Request(`https://internal/peak-speed/${dataVersion ?? "v0"}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const body = await getVizPayload<PeakSpeedResponse>(
    ctx.env.DB,
    "peak-speed",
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
