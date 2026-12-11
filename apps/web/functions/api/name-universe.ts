// GET /api/name-universe
// Returns every name above a minimum threshold with fields needed for the
// galaxy visualization: debut year, peak year, peak count, sex, status.
// Used to render 20k+ "stars" in the Name Universe canvas visualization.
//
// Pre-computed at ingest into viz_payloads (packages/shared/src/viz-payloads.ts)
// and read here via chunked payload reassembly, falling back to live queries.

import { getMeta, getVizPayload, META_KEYS, type NameUniverseResponse } from "@nv/shared";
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
  const cacheKey = new Request(`https://internal/name-universe/${dataVersion ?? "v0"}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const body = await getVizPayload<NameUniverseResponse>(
    ctx.env.DB,
    "name-universe",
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
