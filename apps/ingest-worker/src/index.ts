// SSA ingest worker. The weekly cron runs newsletter housekeeping only; the
// SSA load is started by hand through /run (SSA blocks the scheduled fetch).
//
//   /run → runIngest() → check ETag → fetch zip (or read R2) → parse →
//          enqueue 1k-row chunks on INGEST_QUEUE → enqueue finalize message
//   Queue → queue() → insert chunks into name_year_raw_staging
//                   → on finalize, aggregate into names_staging /
//                     name_years_staging, swap onto live, set data_version
//
// The staging-swap pattern means reads against /api/* keep seeing
// consistent old data until the swap completes inside one transaction.

import {
  META_KEYS,
  getMeta,
  setMeta,
  enrichName,
  revalidateRankings,
  revalidateVizPayloads,
  sweepOldAnalyticsEvents,
  sweepRateLimits,
  sweepStalePending,
} from "@nv/shared";
import type {
  ExecutionContext,
  MessageBatch,
  ScheduledController,
} from "@cloudflare/workers-types";

import { fetchNamesZip, headEtag, unpackYobFiles } from "./ssa";
import { fetchStateZip, enqueueStateRows } from "./states-ingest";
import { webBotAuthHeaders } from "./webbotauth";
import { parseYob } from "./parse";
import { CHUNK_ROWS, type IngestMessage, type ChunkRow, type YearTotalRow } from "./chunks";
import { ensureStaging, clearStagingForRun, insertRowChunk, insertStateRows, upsertYearTotals } from "./upsert";
import { finalize } from "./compute";
import {
  DIASPORA_MAX_PAGES,
  clearDiasporaStaging,
  computeDiasporaChunk,
  loadStateYearTotals,
  swapDiasporaStaging,
} from "./diaspora-compute";

// Augment the generated Env with the secret binding (not in wrangler.toml)
// and the state-data URL var.
declare global {
  interface Env {
    TRIGGER_SECRET: string;
    STATE_SSA_URL: string;
    // Ed25519 private key (JWK, e.g. `{"kty":"OKP","crv":"Ed25519","d":"...","x":"..."}`)
    // used to sign outbound SSA.gov fetches per Web Bot Auth. Optional — set
    // as a Worker secret (`wrangler secret put WEBBOTAUTH_PRIVATE_KEY_JWK`).
    // Its public half must match the key published at
    // /.well-known/http-message-signatures-directory. Unset = fetches go out
    // unsigned, same as before this existed.
    WEBBOTAUTH_PRIVATE_KEY_JWK?: string;
  }
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // Newsletter & event-table housekeeping share this cron because they share the database.
    // The subscribe endpoint sweeps opportunistically too, but that only fires
    // when someone signs up — a pending row on a quiet week would otherwise
    // outlive the confirmation window the email promises it won't.
    ctx.waitUntil(
      Promise.all([
        sweepStalePending(env.DB),
        sweepRateLimits(env.DB),
        sweepOldAnalyticsEvents(env.DB),
      ]).catch((err) => {
        console.error(
          JSON.stringify({
            message: "scheduled housekeeping sweep failed",
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }),
    );

    // The weekly SSA download is off on purpose. SSA.gov answers this Worker
    // with 403 on every run, so the cron only logged a failure each week.
    // SSA publishes once a year (usually May): download names.zip by hand,
    // put it in R2, then POST /run?r2key=<key> (see README "Data refresh").
  },

  // Manual trigger via `wrangler dev --test-scheduled` hits this path.
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/__scheduled" || url.pathname === "/run") {
      const auth = req.headers.get("Authorization") ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!env.TRIGGER_SECRET || !(await timingSafeCompare(token, env.TRIGGER_SECRET))) {
        return new Response("unauthorized\n", { status: 401 });
      }
      const force = url.searchParams.get("force") === "1";
      const r2Key = url.searchParams.get("r2key");
      const source = url.searchParams.get("source");
      const run = source === "state" ? runStateIngest(env, force, r2Key) : runIngest(env, force, r2Key);
      ctx.waitUntil(
        run.catch((err) => {
          console.error(
            JSON.stringify({
              message: "manual ingest failed",
              source: source ?? "national",
              error: err instanceof Error ? err.message : String(err),
            }),
          );
          throw err;
        }),
      );
      return new Response("ingest started\n", { status: 202 });
    }
    // Compute the diaspora summary inline (used to verify after seeding
    // name_states; production runs it via the delayed diaspora-finalize queue
    // message instead). Bounded loop over the whole table.
    if (url.pathname === "/compute-diaspora") {
      const auth = req.headers.get("Authorization") ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!env.TRIGGER_SECRET || !(await timingSafeCompare(token, env.TRIGGER_SECRET))) {
        return new Response("unauthorized\n", { status: 401 });
      }
      await clearDiasporaStaging(env.DB);
      const totals = await loadStateYearTotals(env.DB);
      let cursor: { name: string; sex: "M" | "F" } | null = null;
      let names = 0;
      do {
        const r = await computeDiasporaChunk(env.DB, cursor, DIASPORA_MAX_PAGES, totals);
        names += r.namesDone;
        cursor = r.nextCursor;
      } while (cursor);
      await swapDiasporaStaging(env.DB);
      // Diaspora does not touch name_years, so the rankings cache survives this
      // cache-busting bump — carry its marker onto the new version.
      const diasporaVersion = crypto.randomUUID();
      const priorVersion = (await getMeta(env.DB, META_KEYS.dataVersion)) ?? "";
      await revalidateRankings(env.DB, diasporaVersion);
      await revalidateVizPayloads(env.DB, priorVersion, diasporaVersion);
      await setMeta(env.DB, META_KEYS.dataVersion, diasporaVersion);
      return Response.json({ ok: true, namesComputed: names });
    }
    if (url.pathname === "/health") {
      const dv = await getMeta(env.DB, META_KEYS.dataVersion);
      const li = await getMeta(env.DB, META_KEYS.lastIngestAt);
      return Response.json({ dataVersion: dv, lastIngestAt: li });
    }
    if (url.pathname === "/enrich") {
      const name = (url.searchParams.get("name") ?? "").trim();
      const sex = (url.searchParams.get("sex") ?? "").trim().toUpperCase();
      if (!name) return Response.json({ error: "missing_name" }, { status: 400 });
      const result = await enrichName(
        env.DB,
        name,
        sex === "M" || sex === "F" ? sex : undefined,
      );
      return Response.json(result, {
        headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=86400" },
      });
    }
    return new Response("not found\n", { status: 404 });
  },

  async queue(batch: MessageBatch<IngestMessage>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      try {
        await handleMessage(env, msg.body);
        msg.ack();
      } catch (err) {
        console.error(
          JSON.stringify({
            message: "queue message failed",
            error: err instanceof Error ? err.message : String(err),
            msgType: msg.body.type,
            runId: msg.body.runId,
          }),
        );
        msg.retry();
      }
    }
  },
};

async function runIngest(env: Env, force: boolean, r2Key: string | null): Promise<void> {
  // When an R2 key is provided, skip ETag check and read the zip directly from R2.
  if (!r2Key) {
    const lastEtag = await getMeta(env.DB, META_KEYS.lastSsaEtag);
    const head = await headEtag(
      env.SSA_URL,
      await webBotAuthHeaders(env.WEBBOTAUTH_PRIVATE_KEY_JWK, env.SSA_URL),
    );
    if (!force && head && lastEtag && head === lastEtag) {
      console.log(JSON.stringify({ message: "ingest skipped", reason: "etag_unchanged", etag: head }));
      return;
    }
  }

  const runId = crypto.randomUUID();
  console.log(
    JSON.stringify({ message: "ingest starting", runId, r2Key }),
  );

  try {
    let bytes: Uint8Array;
    let etag: string | null;

    if (r2Key) {
      const obj = await env.INGEST_CACHE.get(r2Key);
      if (!obj) throw new Error(`R2 object not found: ${r2Key}`);
      bytes = new Uint8Array(await obj.arrayBuffer());
      etag = obj.httpEtag ?? null;
    } else {
      const result = await fetchNamesZip(
        env.SSA_URL,
        await webBotAuthHeaders(env.WEBBOTAUTH_PRIVATE_KEY_JWK, env.SSA_URL),
      );
      bytes = result.bytes;
      etag = result.etag;
      await env.INGEST_CACHE.put(`names-${new Date().toISOString().slice(0, 10)}.zip`, bytes);
    }

    const yobs = unpackYobFiles(bytes);
    if (!yobs.length) throw new Error("no yob*.txt files in SSA zip");
    const ym = yobs[0]!.year;
    const yM = yobs[yobs.length - 1]!.year;

    await ensureStaging(env.DB);
    await clearStagingForRun(env.DB, runId);

    // Fan out: one queue message per CHUNK_ROWS rows, plus year-totals msgs.
    let buf: ChunkRow[] = [];
    let bufYear = 0;
    let totalRowsEnqueued = 0;
    const totals = new Map<string, YearTotalRow>();

    const flush = async () => {
      if (!buf.length) return;
      totalRowsEnqueued += buf.length;
      await env.INGEST_QUEUE.send({ type: "rows", runId, year: bufYear, rows: buf });
      buf = [];
    };

    for (const yob of yobs) {
      bufYear = yob.year;
      for (const row of parseYob(yob.year, yob.text)) {
        buf.push({ name: row.name, sex: row.sex, count: row.count });
        const tk = row.year + ":" + row.sex;
        const t = totals.get(tk);
        if (t) t.total += row.count;
        else totals.set(tk, { year: row.year, sex: row.sex, total: row.count });
        if (buf.length >= CHUNK_ROWS) await flush();
      }
      await flush();
    }

    await env.INGEST_QUEUE.send({ type: "year-totals", runId, totals: [...totals.values()] });
    await env.INGEST_QUEUE.send(
      { type: "finalize", runId, ym, yM, etag, expectedRows: totalRowsEnqueued, attempt: 0 },
      { delaySeconds: 120 },
    );

    console.log(
      JSON.stringify({ message: "ingest enqueued", runId, years: { min: ym, max: yM }, expectedRows: totalRowsEnqueued }),
    );
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "ingest failed",
        runId,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    throw err;
  }
}

// State-level ingest for the diaspora map. Fetches namesbystate.zip, caches it
// in R2, fans rows onto the queue, then schedules the diaspora compute to run
// after the row chunks have drained.
async function runStateIngest(env: Env, force: boolean, r2Key: string | null): Promise<void> {
  if (!r2Key) {
    const lastEtag = await getMeta(env.DB, META_KEYS.lastStateSsaEtag);
    const head = await headEtag(
      env.STATE_SSA_URL,
      await webBotAuthHeaders(env.WEBBOTAUTH_PRIVATE_KEY_JWK, env.STATE_SSA_URL),
    );
    if (!force && head && lastEtag && head === lastEtag) {
      console.log(JSON.stringify({ message: "state ingest skipped", reason: "etag_unchanged", etag: head }));
      return;
    }
  }

  const runId = crypto.randomUUID();
  console.log(JSON.stringify({ message: "state ingest starting", runId, r2Key }));

  let bytes: Uint8Array;
  let etag: string | null;
  if (r2Key) {
    const obj = await env.INGEST_CACHE.get(r2Key);
    if (!obj) throw new Error(`R2 object not found: ${r2Key}`);
    bytes = new Uint8Array(await obj.arrayBuffer());
    etag = obj.httpEtag ?? null;
  } else {
    const result = await fetchStateZip(
      env.STATE_SSA_URL,
      await webBotAuthHeaders(env.WEBBOTAUTH_PRIVATE_KEY_JWK, env.STATE_SSA_URL),
    );
    bytes = result.bytes;
    etag = result.etag;
    await env.INGEST_CACHE.put(`names-by-state-${new Date().toISOString().slice(0, 10)}.zip`, bytes);
  }

  const { rows, files } = await enqueueStateRows(bytes, env.INGEST_QUEUE, runId);
  await setMeta(env.DB, META_KEYS.lastStateSsaEtag, etag ?? "");

  // Defer the compute so the ~thousands of state-rows messages land first.
  await env.INGEST_QUEUE.send(
    { type: "diaspora-finalize", runId, cursor: null },
    { delaySeconds: 300 },
  );

  console.log(JSON.stringify({ message: "state ingest enqueued", runId, rows, files }));
}

async function handleMessage(env: Env, msg: IngestMessage): Promise<void> {
  switch (msg.type) {
    case "rows":
      await insertRowChunk(env.DB, msg.runId, msg.year, msg.rows);
      return;

    case "year-totals":
      await upsertYearTotals(env.DB, msg.totals);
      return;

    case "state-rows":
      await insertStateRows(env.DB, msg.rows);
      return;

    case "diaspora-finalize": {
      // First message of a chain (cursor null) resets staging; subsequent
      // messages resume from the cursor. The message whose chunk exhausts the
      // table swaps staging onto live.
      if (msg.cursor === null) await clearDiasporaStaging(env.DB);
      // Denominators are small (~6k rows) and cheap to reload per message; the
      // chain spans many messages so we can't thread them through state.
      const totals = await loadStateYearTotals(env.DB);
      const { nextCursor } = await computeDiasporaChunk(
        env.DB,
        msg.cursor,
        DIASPORA_MAX_PAGES,
        totals,
      );
      if (nextCursor) {
        await env.INGEST_QUEUE.send({ type: "diaspora-finalize", runId: msg.runId, cursor: nextCursor });
      } else {
        await swapDiasporaStaging(env.DB);
        const diasporaVersion = crypto.randomUUID();
        const priorVersion = (await getMeta(env.DB, META_KEYS.dataVersion)) ?? "";
        await revalidateRankings(env.DB, diasporaVersion);
        await revalidateVizPayloads(env.DB, priorVersion, diasporaVersion);
        // NOTE: this bump deliberately does NOT revalidate state_year_rankings
        // — the state ingest just rewrote name_states, so the state rankings
        // cache must go stale. Readers fall back to the live query until
        // someone reruns `npm run backfill-state-rankings` (same manual-rerun
        // requirement as build-shadow-matches after a national refresh).
        await setMeta(env.DB, META_KEYS.dataVersion, diasporaVersion);
        console.log(JSON.stringify({ message: "diaspora compute complete", runId: msg.runId }));
      }
      return;
    }

    case "finalize": {
      try {
        if (typeof msg.expectedRows === "number") {
          const staged = await env.DB.prepare(
            "SELECT COUNT(*) AS n FROM name_year_raw_staging WHERE run_id = ?1",
          )
            .bind(msg.runId)
            .first<{ n: number }>();
          const stagedCount = Number(staged?.n ?? 0);
          if (stagedCount < msg.expectedRows) {
            const attempt = msg.attempt ?? 0;
            if (attempt >= 10) {
              throw new Error(
                `ingest finalize barrier timed out: expected ${msg.expectedRows} staged rows, got ${stagedCount}`,
              );
            }
            console.log(
              JSON.stringify({
                message: "ingest finalize waiting on staging rows",
                runId: msg.runId,
                stagedCount,
                expectedRows: msg.expectedRows,
                attempt: attempt + 1,
              }),
            );
            await env.INGEST_QUEUE.send(
              {
                type: "finalize",
                runId: msg.runId,
                ym: msg.ym,
                yM: msg.yM,
                etag: msg.etag,
                expectedRows: msg.expectedRows,
                attempt: attempt + 1,
              },
              { delaySeconds: 60 },
            );
            return;
          }
        }
        // Minted before finalize so the rankings cache can be published under
        // the same version written to meta below.
        const dataVersion = crypto.randomUUID();
        const result = await finalize(env.DB, {
          runId: msg.runId,
          ym: msg.ym,
          yM: msg.yM,
          dataVersion,
        });
        // NOTE: bumping max_year below immediately makes every /name/:name/
        // page's "Meet your shadow" link point at msg.yM, but
        // name_shadow_matches (and the enrichment tables) are precomputed
        // offline and won't cover the new year until someone reruns
        // `npm run build-shadow-matches && npm run seed-shadow-matches`
        // (same manual-rerun requirement as build-enrichment/seed-enrichment).
        // Until that runs, shadow links for the new year 404 gracefully —
        // they don't error — but do rerun it after every SSA refresh.
        await Promise.all([
          setMeta(env.DB, META_KEYS.minYear, String(msg.ym)),
          setMeta(env.DB, META_KEYS.maxYear, String(msg.yM)),
          setMeta(env.DB, META_KEYS.totalNames, String(result.namesInserted)),
          setMeta(env.DB, META_KEYS.totalRows, String(result.rowsInserted)),
          setMeta(env.DB, META_KEYS.lastIngestAt, new Date().toISOString()),
          setMeta(env.DB, META_KEYS.lastSsaEtag, msg.etag ?? ""),
          setMeta(env.DB, META_KEYS.dataVersion, dataVersion),
        ]);
        // Best-effort cleanup of the per-run buffer.
        await env.DB.prepare("DELETE FROM name_year_raw_staging WHERE run_id = ?1").bind(msg.runId).run();
        console.log(
          JSON.stringify({
            message: "ingest complete",
            runId: msg.runId,
            rowsInserted: result.rowsInserted,
            namesInserted: result.namesInserted,
            dataVersion,
          }),
        );
      } catch (err) {
        console.error(
          JSON.stringify({
            message: "ingest finalize failed",
            runId: msg.runId,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
        throw err;
      }
      return;
    }
  }
}

async function timingSafeCompare(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [aHash, bHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(new Uint8Array(aHash), new Uint8Array(bHash));
}
