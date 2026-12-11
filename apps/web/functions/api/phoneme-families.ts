// GET /api/phoneme-families
// Groups names by their terminal phonemes (last 3 and 4 chars) to reveal
// "naming dynasties" — the Aiden/Jayden/Hayden cluster, the Emma/Ella/Anna family.
// Returns nodes + implicit family groupings for a force-directed network visualization.
//
// Pre-computed at ingest into viz_payloads (packages/shared/src/viz-payloads.ts)
// and read here as a single row, falling back to live computation if needed.

import { getMeta, getVizPayload, META_KEYS, type PhonemeFamiliesResponse } from "@nv/shared";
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
  const cacheKey = new Request(`https://internal/phoneme-families/${dataVersion ?? "v0"}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const body = await getVizPayload<PhonemeFamiliesResponse>(
    ctx.env.DB,
    "phoneme-families",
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
