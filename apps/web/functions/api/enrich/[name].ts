import {
  getNameEnrichmentBundle,
  getNameSexRows,
  type Sex,
} from "@nv/shared";
import type { PagesFunction } from "@cloudflare/workers-types";
import { safeDecodeURIComponent } from "../../_params";

export const onRequestGet: PagesFunction<Env, "name"> = async (ctx) => {
  const name = ctx.params.name;
  if (typeof name !== "string" || !name) return new Response("missing name", { status: 400 });

  const reqUrl = new URL(ctx.request.url);
  const requestedSex = (reqUrl.searchParams.get("sex") ?? "").trim().toUpperCase();
  if (requestedSex && requestedSex !== "M" && requestedSex !== "F") {
    return Response.json({ error: "invalid_sex" }, { status: 400 });
  }

  const decoded = safeDecodeURIComponent(name);
  if (decoded === null) {
    return Response.json({ error: "invalid_encoding" }, { status: 400 });
  }
  const nameLower = decoded.toLowerCase();
  const rows = await getNameSexRows(ctx.env.DB, nameLower);

  if (!rows.length) {
    return Response.json(
      { error: "not_found" },
      {
        status: 404,
        headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" },
      },
    );
  }

  const sex = (requestedSex || rows[0]!.sex) as Sex;
  const selected = rows.find((row) => row.sex === sex);
  if (!selected) {
    return Response.json(
      { error: "not_found" },
      {
        status: 404,
        headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" },
      },
    );
  }

  const bundle = await getNameEnrichmentBundle(ctx.env.DB, nameLower, sex);

  return Response.json({
    name: selected.name,
    nameLower,
    sex,
    profile: bundle.profile,
    catalysts: bundle.catalysts,
    historicalProfiles: bundle.historicalProfiles,
    regionalAnomalies: bundle.regionalAnomalies,
  }, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, s-maxage=604800, stale-while-revalidate=86400",
    },
  });
};
