// GET /api/gender-crossings
// Names used significantly in BOTH sexes, with year-by-year M vs F counts.
// Pre-computes the crossing year where dominant sex flipped (e.g. Riley going F, Shirley going F).
//
// Pre-computed at ingest into viz_payloads (packages/shared/src/viz-payloads.ts)
// and read here as a single row, falling back to live computation if no payload
// has been published for the current data_version.

import { getMeta, getVizPayload, META_KEYS, type GenderCrossingsResponse } from "@nv/shared";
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
  const cacheKey = new Request(`https://internal/gender-crossings/${dataVersion ?? "v0"}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const body = await getVizPayload<GenderCrossingsResponse>(
    ctx.env.DB,
    "gender-crossings",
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
