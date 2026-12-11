// Pre-computed payloads for the whole-dataset visualisation endpoints
// (`viz_payloads`, migration 0023).
//
// Each of these endpoints aggregates every row of name_years to emit a few
// hundred KB of JSON. Measured on production, one uncached request read 4.4M to
// 15.3M rows and took 8–34 seconds. The inputs change once a year, so the work
// is done at ingest and the endpoint reads one row.
//
// Three pieces per endpoint, kept separate on purpose:
//   collect*  — pulls the aggregate from D1, one year per statement so peak
//               memory stays flat (see the Error 1101 note in d1-queries.ts).
//   build*    — pure shaping. No D1, so it is directly testable and is the
//               single definition of each response body.
//   getVizPayload — read the stored payload, or collect+build on the spot.
//
// The endpoints and the ingest writer both go through build*, so a stored
// payload and a live-computed one cannot drift.

import type { D1Database } from "@cloudflare/workers-types";
import { decodeSpark } from "./spark-blob";
import { chunkedIn } from "./d1-chunk";
import type { DecadeTopRow, DecadeTopSparkRow } from "./d1-queries";
import type { Sex } from "./schema";

export const VIZ_KEYS = [
  "concentration",
  "terminal-letters",
  "suffix-waves",
  "name-survival",
  "decades-summary",
  "gender-crossings",
  "name-universe",
  "phoneme-families",
  "peak-speed",
] as const;
export type VizKey = (typeof VIZ_KEYS)[number];

// How many per-year statements to pipeline in one db.batch(). Matches the
// batching used by the rank readers.
const YEAR_BATCH = 12;

async function dataYears(db: D1Database): Promise<number[]> {
  const r = await db.prepare(`SELECT DISTINCT year FROM year_totals ORDER BY year`).all<{ year: number }>();
  return (r.results ?? []).map((row) => row.year);
}

// Runs `make(year)` for every year, YEAR_BATCH statements at a time, and hands
// each year's rows to `onRows`. Keeps every statement scoped to a single year.
async function perYear<T>(
  db: D1Database,
  years: number[],
  make: (year: number) => ReturnType<D1Database["prepare"]>,
  onRows: (year: number, rows: T[]) => void,
): Promise<void> {
  for (let i = 0; i < years.length; i += YEAR_BATCH) {
    const slice = years.slice(i, i + YEAR_BATCH);
    const results = await db.batch<T>(slice.map((year) => make(year)));
    results.forEach((res, idx) => onRows(slice[idx]!, res.results ?? []));
  }
}

/* ------------------------------------------------------------------ *
 * /api/concentration
 * ------------------------------------------------------------------ */

export interface ConcentrationYear {
  year: number;
  sex: Sex;
  hhi: number;
  top1Share: number;
  top10Share: number;
  uniqueNames: number;
  total: number;
}

export interface ConcentrationResponse {
  ym: number;
  yM: number;
  data: ConcentrationYear[];
}

interface ConcentrationRow {
  year: number;
  sex: Sex;
  hhi: number;
  top1_share: number;
  top10_share: number;
  unique_names: number;
  total: number;
}

export async function collectConcentration(db: D1Database): Promise<ConcentrationRow[]> {
  const years = await dataYears(db);
  const out: ConcentrationRow[] = [];
  await perYear<Omit<ConcentrationRow, "year">>(
    db,
    years,
    (year) =>
      db
        .prepare(
          `WITH ranked AS (
             SELECT n.sex, ny.count,
                    ROW_NUMBER() OVER (PARTITION BY n.sex ORDER BY ny.count DESC) AS rn
               FROM name_years ny
               JOIN names n ON n.id = ny.name_id
              WHERE ny.year = ?1
           )
           SELECT r.sex,
                  SUM(CAST(r.count AS REAL) * r.count) / (yt.total * yt.total) AS hhi,
                  SUM(CASE WHEN r.rn = 1 THEN r.count ELSE 0 END) * 1.0 / yt.total AS top1_share,
                  SUM(CASE WHEN r.rn <= 10 THEN r.count ELSE 0 END) * 1.0 / yt.total AS top10_share,
                  COUNT(*) AS unique_names,
                  yt.total AS total
             FROM ranked r
             JOIN year_totals yt ON yt.year = ?1 AND yt.sex = r.sex
            GROUP BY r.sex, yt.total
            ORDER BY r.sex`,
        )
        .bind(year),
    (year, rows) => {
      for (const r of rows) out.push({ year, ...r });
    },
  );
  return out;
}

export function buildConcentration(rows: ConcentrationRow[], ym: number, yM: number): ConcentrationResponse {
  return {
    ym,
    yM,
    data: rows.map((r) => ({
      year: r.year,
      sex: r.sex,
      hhi: r.hhi,
      top1Share: r.top1_share,
      top10Share: r.top10_share,
      uniqueNames: r.unique_names,
      total: r.total,
    })),
  };
}

/* ------------------------------------------------------------------ *
 * /api/terminal-letters
 * ------------------------------------------------------------------ */

export interface TerminalLettersResponse {
  ym: number;
  yM: number;
  years: number[];
  letters: string[];
  F: number[][];
  M: number[][];
  Fraw: number[][];
  Mraw: number[][];
}

interface LetterRow {
  year: number;
  sex: Sex;
  letter: string;
  count: number;
}

export async function collectTerminalLetters(db: D1Database): Promise<LetterRow[]> {
  const years = await dataYears(db);
  const out: LetterRow[] = [];
  await perYear<Omit<LetterRow, "year">>(
    db,
    years,
    (year) =>
      db
        .prepare(
          `SELECT n.sex, UPPER(SUBSTR(n.name, -1)) AS letter, SUM(ny.count) AS count
             FROM name_years ny
             JOIN names n ON n.id = ny.name_id
            WHERE ny.year = ?1
            GROUP BY n.sex, letter
            ORDER BY n.sex, letter`,
        )
        .bind(year),
    (year, rows) => {
      for (const r of rows) out.push({ year, ...r });
    },
  );
  return out;
}

export function buildTerminalLetters(rows: LetterRow[], ym: number, yM: number): TerminalLettersResponse {
  const yearSet = new Set<number>();
  const letterSet = new Set<string>();
  for (const r of rows) {
    yearSet.add(r.year);
    if (/^[A-Z]$/.test(r.letter)) letterSet.add(r.letter);
  }
  const years = [...yearSet].sort((a, b) => a - b);
  const letters = [...letterSet].sort();

  const yearIdx = new Map(years.map((y, i) => [y, i]));
  const letterIdx = new Map(letters.map((l, i) => [l, i]));
  const grid = () => Array.from({ length: years.length }, () => new Array<number>(letters.length).fill(0));
  const Fraw = grid();
  const Mraw = grid();

  for (const r of rows) {
    if (!/^[A-Z]$/.test(r.letter)) continue;
    const yi = yearIdx.get(r.year)!;
    const li = letterIdx.get(r.letter)!;
    const target = r.sex === "F" ? Fraw[yi] : Mraw[yi];
    if (target) target[li] = r.count;
  }

  // Shares within each year, rounded to 4 decimals (matches the pre-existing
  // response contract the client charts against).
  const share = (raw: number[][]) =>
    raw.map((row) => {
      const total = row.reduce((s, v) => s + v, 0);
      return total === 0 ? row : row.map((v) => Math.round((v / total) * 10000) / 10000);
    });

  return { ym, yM, years, letters, F: share(Fraw), M: share(Mraw), Fraw, Mraw };
}

/* ------------------------------------------------------------------ *
 * /api/suffix-waves
 * ------------------------------------------------------------------ */

export const SUFFIX_TOP_N = 20;

export interface SuffixWavesResponse {
  ym: number;
  yM: number;
  suffixes: string[];
  years: number[];
  F: number[][];
  M: number[][];
}

interface SuffixRow {
  year: number;
  sex: Sex;
  suffix: string;
  count: number;
}

export interface SuffixData {
  years: number[];
  topSuffixes: string[];
  rows: SuffixRow[];
}

// Two passes, both per-year. The first ranks suffixes by all-time births while
// returning only ~1k rows per year; the second pulls the per-sex series for the
// top N only. Collecting every (suffix, year, sex) row instead would mean
// holding ~317k rows in Worker memory to use 6k of them.
export async function collectSuffixWaves(db: D1Database, topN = SUFFIX_TOP_N): Promise<SuffixData> {
  const years = await dataYears(db);

  const totals = new Map<string, number>();
  await perYear<{ suffix: string; count: number }>(
    db,
    years,
    (year) =>
      db
        .prepare(
          `SELECT UPPER(SUBSTR(n.name, -3)) AS suffix, SUM(ny.count) AS count
             FROM name_years ny
             JOIN names n ON n.id = ny.name_id
            WHERE ny.year = ?1
            GROUP BY suffix`,
        )
        .bind(year),
    (_year, rows) => {
      for (const r of rows) totals.set(r.suffix, (totals.get(r.suffix) ?? 0) + r.count);
    },
  );

  const topSuffixes = [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, topN)
    .map(([s]) => s);
  if (!topSuffixes.length) return { years, topSuffixes, rows: [] };

  const placeholders = topSuffixes.map((_, i) => `?${i + 2}`).join(", ");
  const rows: SuffixRow[] = [];
  await perYear<Omit<SuffixRow, "year">>(
    db,
    years,
    (year) =>
      db
        .prepare(
          `SELECT UPPER(SUBSTR(n.name, -3)) AS suffix, n.sex, SUM(ny.count) AS count
             FROM name_years ny
             JOIN names n ON n.id = ny.name_id
            WHERE ny.year = ?1
              AND UPPER(SUBSTR(n.name, -3)) IN (${placeholders})
            GROUP BY suffix, n.sex`,
        )
        .bind(year, ...topSuffixes),
    (year, res) => {
      for (const r of res) rows.push({ year, ...r });
    },
  );

  return { years, topSuffixes, rows };
}

export function buildSuffixWaves(data: SuffixData, ym: number, yM: number): SuffixWavesResponse {
  const years = [...data.years].sort((a, b) => a - b);
  const yearIdx = new Map(years.map((y, i) => [y, i]));
  const suffixIdx = new Map(data.topSuffixes.map((s, i) => [s, i]));
  const width = data.topSuffixes.length;

  const grid = () => years.map(() => new Array<number>(width).fill(0));
  const F = grid();
  const M = grid();

  for (const r of data.rows) {
    const yi = yearIdx.get(r.year);
    const si = suffixIdx.get(r.suffix);
    if (yi === undefined || si === undefined) continue;
    const target = r.sex === "F" ? F[yi] : M[yi];
    if (target) target[si] = r.count;
  }

  return { ym, yM, suffixes: data.topSuffixes, years, F, M };
}

/* ------------------------------------------------------------------ *
 * /api/name-survival
 * ------------------------------------------------------------------ */

export interface SurvivalPoint {
  decade: number;
  sex: Sex;
  offset: number;
  rate: number;
  alive: number;
  cohortSize: number;
}

export interface NameSurvivalResponse {
  ym: number;
  yM: number;
  data: SurvivalPoint[];
}

export interface SurvivalData {
  sizes: { cohort: number; sex: Sex; total: number }[];
  alive: { cohort: number; sex: Sex; year: number; alive: number }[];
}

// Cohorts are keyed on names.first_year, so cohort membership is fixed and only
// the per-year "still appearing" count needs the year-by-year walk.
export async function collectNameSurvival(db: D1Database, yM: number): Promise<SurvivalData> {
  const cutoff = yM - 5; // matches the endpoint's existing cohort cutoff
  const sizesRes = await db
    .prepare(
      `SELECT (first_year / 10 * 10) AS cohort, sex, COUNT(*) AS total
         FROM names
        WHERE first_year >= 1880 AND first_year <= ?1
        GROUP BY cohort, sex`,
    )
    .bind(cutoff)
    .all<{ cohort: number; sex: Sex; total: number }>();

  const years = await dataYears(db);
  const alive: SurvivalData["alive"] = [];
  await perYear<{ cohort: number; sex: Sex; alive: number }>(
    db,
    years,
    (year) =>
      db
        .prepare(
          `SELECT (n.first_year / 10 * 10) AS cohort, n.sex, COUNT(*) AS alive
             FROM name_years ny
             JOIN names n ON n.id = ny.name_id
            WHERE ny.year = ?1
              AND n.first_year >= 1880 AND n.first_year <= ?2
            GROUP BY cohort, n.sex`,
        )
        .bind(year, cutoff),
    (year, rows) => {
      for (const r of rows) alive.push({ cohort: r.cohort, sex: r.sex, year, alive: r.alive });
    },
  );

  return { sizes: sizesRes.results ?? [], alive };
}

export function buildNameSurvival(data: SurvivalData, ym: number, yM: number): NameSurvivalResponse {
  const sizeOf = new Map(data.sizes.map((s) => [`${s.cohort}\x00${s.sex}`, s.total]));

  const points: SurvivalPoint[] = [];
  for (const a of data.alive) {
    const total = sizeOf.get(`${a.cohort}\x00${a.sex}`);
    if (!total) continue;
    const offset = a.year - a.cohort;
    if (offset < 0 || offset > 140) continue;
    points.push({
      decade: a.cohort,
      sex: a.sex,
      offset,
      rate: Math.round((a.alive / total) * 10000) / 10000,
      alive: a.alive,
      cohortSize: total,
    });
  }

  points.sort((x, y) => x.decade - y.decade || x.sex.localeCompare(y.sex) || x.offset - y.offset);
  return { ym, yM, data: points };
}

/* ------------------------------------------------------------------ *
 * /api/decades-summary
 * ------------------------------------------------------------------ */

export interface DecadesSummaryEntry {
  label: string;
  startYear: number;
  endYear: number;
  names: DecadeTopSparkRow[];
}

export interface DecadesSummaryResponse {
  ym: number;
  yM: number;
  decades: DecadesSummaryEntry[];
}

export async function collectDecadesSummary(
  db: D1Database,
  ym: number,
  yM: number,
  limit = 5,
): Promise<DecadesSummaryEntry[]> {
  const startDecade = Math.floor(ym / 10) * 10;
  const endDecade = Math.floor(yM / 10) * 10;
  if (yM <= 0 || endDecade < startDecade) return [];

  const cappedLimit = Math.max(1, limit);
  const decades: DecadesSummaryEntry[] = [];
  for (let d = endDecade; d >= startDecade; d -= 10) {
    const startYear = d;
    const endYear = d + 9;
    const r = await db
      .prepare(
        `WITH ranked AS (
           SELECT n.name, n.sex, SUM(ny.count) AS decade_total,
                  ROW_NUMBER() OVER (ORDER BY SUM(ny.count) DESC) AS rank,
                  n.spark_blob
             FROM name_years ny
             JOIN names n ON n.id = ny.name_id
            WHERE ny.year >= ?1 AND ny.year <= ?2
            GROUP BY n.id
         )
         SELECT name, sex, decade_total, rank, spark_blob
           FROM ranked
          WHERE rank <= ?3
          ORDER BY rank`,
      )
      .bind(startYear, endYear, cappedLimit)
      .all<DecadeTopRow & { spark_blob: ArrayBuffer | Uint8Array | readonly number[] | null }>();

    const names: DecadeTopSparkRow[] = (r.results ?? []).map((row) => ({
      name: row.name,
      sex: row.sex,
      decade_total: row.decade_total,
      rank: row.rank,
      spark: row.spark_blob ? decodeSpark(row.spark_blob) : [],
    }));
    if (names.length) {
      decades.push({ label: `${d}s`, startYear, endYear, names });
    }
  }
  return decades;
}

export function buildDecadesSummary(
  entries: DecadesSummaryEntry[],
  ym: number,
  yM: number,
): DecadesSummaryResponse {
  return { ym, yM, decades: entries };
}

/* ------------------------------------------------------------------ *
 * /api/gender-crossings
 * ------------------------------------------------------------------ */

export interface CrossingName {
  name: string;
  crossingYear: number | null;
  direction: "M→F" | "F→M" | "contested" | null;
  years: number[];
  m: number[];
  f: number[];
  mTotal: number;
  fTotal: number;
}

export interface GenderCrossingsResponse {
  ym: number;
  yM: number;
  names: CrossingName[];
}

export interface GenderCrossingsData {
  rows: { name: string; m_id: number; f_id: number; m_total: number; f_total: number }[];
  yearRows: { name_id: number; year: number; count: number }[];
}

export async function collectGenderCrossings(db: D1Database): Promise<GenderCrossingsData> {
  const candidates = await db
    .prepare(
      `SELECT name,
              MAX(CASE WHEN sex = 'M' THEN id END) AS m_id,
              MAX(CASE WHEN sex = 'F' THEN id END) AS f_id,
              SUM(CASE WHEN sex = 'M' THEN total_count ELSE 0 END) AS m_total,
              SUM(CASE WHEN sex = 'F' THEN total_count ELSE 0 END) AS f_total
         FROM names
        GROUP BY name
       HAVING COUNT(DISTINCT sex) = 2
        ORDER BY (m_total + f_total) DESC`,
    )
    .all<{ name: string; m_id: number; f_id: number; m_total: number; f_total: number }>();

  const rows = (candidates.results ?? []).filter((r) => r.m_total >= 500 && r.f_total >= 500).slice(0, 80);
  if (rows.length === 0) return { rows: [], yearRows: [] };

  const allIds = rows.flatMap((r) => [r.m_id, r.f_id]).filter((id): id is number => id != null);
  const yearRows = allIds.length
    ? await chunkedIn<{ name_id: number; year: number; count: number }>(
        db,
        allIds,
        (ph) => `SELECT name_id, year, count FROM name_years WHERE name_id IN (${ph})`,
      )
    : [];

  return { rows, yearRows };
}

export function buildGenderCrossings(data: GenderCrossingsData, ym: number, yM: number): GenderCrossingsResponse {
  const byId = new Map<number, { year: number; count: number }[]>();
  for (const r of data.yearRows) {
    let arr = byId.get(r.name_id);
    if (!arr) {
      arr = [];
      byId.set(r.name_id, arr);
    }
    arr.push({ year: r.year, count: r.count });
  }

  const names: CrossingName[] = [];
  for (const row of data.rows) {
    const mSeries = byId.get(row.m_id) ?? [];
    const fSeries = byId.get(row.f_id) ?? [];

    const mByYear = new Map(mSeries.map((r) => [r.year, r.count]));
    const fByYear = new Map(fSeries.map((r) => [r.year, r.count]));
    const allYears = Array.from(new Set([...mByYear.keys(), ...fByYear.keys()])).sort((a, b) => a - b);

    const years: number[] = [];
    const m: number[] = [];
    const f: number[] = [];
    for (const y of allYears) {
      const mv = mByYear.get(y) ?? 0;
      const fv = fByYear.get(y) ?? 0;
      if (mv > 0 || fv > 0) {
        years.push(y);
        m.push(mv);
        f.push(fv);
      }
    }

    let crossingYear: number | null = null;
    let direction: CrossingName["direction"] = null;
    let prevDominant: Sex | null = null;
    for (let i = 0; i < years.length; i++) {
      const dominant: Sex = (m[i] ?? 0) >= (f[i] ?? 0) ? "M" : "F";
      if (prevDominant && dominant !== prevDominant) {
        crossingYear = years[i] ?? null;
        direction = prevDominant === "M" ? "M→F" : "F→M";
        break;
      }
      prevDominant = dominant;
    }

    if (!crossingYear && m.length && f.length) {
      const maxM = Math.max(...m);
      const maxF = Math.max(...f);
      if (maxM > 0 && maxF > 0 && Math.max(maxM, maxF) / Math.min(maxM, maxF) < 3) {
        direction = "contested";
      }
    }

    names.push({
      name: row.name,
      crossingYear,
      direction,
      years,
      m,
      f,
      mTotal: row.m_total,
      fTotal: row.f_total,
    });
  }

  const order: Record<string, number> = { "M→F": 0, "F→M": 1, contested: 2 };
  names.sort((a, b) => {
    const ao = order[a.direction ?? "contested"] ?? 3;
    const bo = order[b.direction ?? "contested"] ?? 3;
    if (ao !== bo) return ao - bo;
    return b.mTotal + b.fTotal - (a.mTotal + a.fTotal);
  });

  return { ym, yM, names };
}

/* ------------------------------------------------------------------ *
 * /api/name-universe
 * ------------------------------------------------------------------ */

export interface UniverseName {
  n: string;
  s: Sex;
  fy: number;
  py: number;
  pc: number;
  st: string;
}

export interface NameUniverseResponse {
  ym: number;
  yM: number;
  names: UniverseName[];
}

interface UniverseRow {
  name: string;
  sex: Sex;
  first_year: number;
  peak_year: number;
  peak_count: number;
  status: string;
}

export async function collectNameUniverse(db: D1Database): Promise<UniverseRow[]> {
  const res = await db
    .prepare(
      `SELECT name, sex, first_year, peak_year, peak_count, status
         FROM names
        WHERE peak_count >= 20
        ORDER BY peak_count DESC`,
    )
    .all<UniverseRow>();
  return res.results ?? [];
}

export function buildNameUniverse(rows: UniverseRow[], ym: number, yM: number): NameUniverseResponse {
  const names: UniverseName[] = rows.map((r) => ({
    n: r.name,
    s: r.sex,
    fy: r.first_year,
    py: r.peak_year,
    pc: r.peak_count,
    st: r.status.charAt(0),
  }));
  return { ym, yM, names };
}

/* ------------------------------------------------------------------ *
 * /api/phoneme-families
 * ------------------------------------------------------------------ */

export interface PhonemeNode {
  name: string;
  sex: Sex;
  peakYear: number;
  peakCount: number;
  firstYear: number;
  status: string;
  end3: string;
  end4: string;
}

export interface PhonemeFamily {
  key: string;
  names: string[];
  totalPeak: number;
  peakDecade: number;
}

export interface PhonemeFamiliesResponse {
  ym: number;
  yM: number;
  nodes: PhonemeNode[];
  families: PhonemeFamily[];
}

export async function collectPhonemeFamilies(db: D1Database): Promise<UniverseRow[]> {
  const res = await db
    .prepare(
      `SELECT name, sex, first_year, peak_year, peak_count, status
         FROM names
        WHERE peak_count >= 300
        ORDER BY peak_count DESC`,
    )
    .all<UniverseRow>();
  return res.results ?? [];
}

export function buildPhonemeFamilies(rows: UniverseRow[], ym: number, yM: number): PhonemeFamiliesResponse {
  const nodes: PhonemeNode[] = rows.map((r) => ({
    name: r.name,
    sex: r.sex,
    peakYear: r.peak_year,
    peakCount: r.peak_count,
    firstYear: r.first_year,
    status: r.status,
    end3: r.name.slice(-3).toUpperCase(),
    end4: r.name.length >= 4 ? r.name.slice(-4).toUpperCase() : r.name.toUpperCase(),
  }));

  const familyMap = new Map<string, PhonemeNode[]>();
  for (const n of nodes) {
    let arr = familyMap.get(n.end3);
    if (!arr) {
      arr = [];
      familyMap.set(n.end3, arr);
    }
    arr.push(n);
  }

  const families: PhonemeFamily[] = [];
  for (const [key, members] of familyMap) {
    if (members.length < 3) continue;
    const totalPeak = members.reduce((s, m) => s + m.peakCount, 0);
    if (totalPeak < 2000) continue;
    const peakDecade =
      Math.round(members.reduce((s, m) => s + m.peakYear * m.peakCount, 0) / totalPeak / 10) * 10;
    families.push({
      key,
      names: members.map((m) => m.name),
      totalPeak,
      peakDecade,
    });
  }

  families.sort((a, b) => b.totalPeak - a.totalPeak);
  return { ym, yM, nodes, families };
}

/* ------------------------------------------------------------------ *
 * /api/peak-speed
 * ------------------------------------------------------------------ */

export interface PeakSpeedName {
  name: string;
  sex: Sex;
  firstYear: number;
  peakYear: number;
  peakCount: number;
  totalCount: number;
  yearsToPeak: number;
  debutDecade: number;
}

export interface PeakSpeedDecade {
  decade: number;
  medianYearsToPeak: number;
  meanYearsToPeak: number;
  count: number;
  sex: Sex;
}

export interface PeakSpeedResponse {
  ym: number;
  yM: number;
  names: PeakSpeedName[];
  decades: PeakSpeedDecade[];
}

interface PeakSpeedRow {
  name: string;
  sex: Sex;
  first_year: number;
  peak_year: number;
  peak_count: number;
  total_count: number;
  years_to_peak: number;
  debut_decade: number;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : (sorted[mid] ?? 0);
}

export async function collectPeakSpeed(db: D1Database, yM: number): Promise<PeakSpeedRow[]> {
  const res = await db
    .prepare(
      `SELECT name, sex, first_year, peak_year, peak_count, total_count,
              (peak_year - first_year) AS years_to_peak,
              (first_year / 10 * 10) AS debut_decade
         FROM names
        WHERE peak_year > first_year
          AND peak_count >= 200
          AND first_year >= 1880
          AND first_year <= ?1 - 5
        ORDER BY debut_decade, years_to_peak`,
    )
    .bind(yM)
    .all<PeakSpeedRow>();
  return res.results ?? [];
}

export function buildPeakSpeed(rows: PeakSpeedRow[], ym: number, yM: number): PeakSpeedResponse {
  const names: PeakSpeedName[] = rows.map((r) => ({
    name: r.name,
    sex: r.sex,
    firstYear: r.first_year,
    peakYear: r.peak_year,
    peakCount: r.peak_count,
    totalCount: r.total_count,
    yearsToPeak: r.years_to_peak,
    debutDecade: r.debut_decade,
  }));

  type DecadeKey = `${number}-${Sex}`;
  const decadeMap = new Map<DecadeKey, number[]>();
  for (const n of names) {
    const k: DecadeKey = `${n.debutDecade}-${n.sex}`;
    let arr = decadeMap.get(k);
    if (!arr) {
      arr = [];
      decadeMap.set(k, arr);
    }
    arr.push(n.yearsToPeak);
  }

  const decades: PeakSpeedDecade[] = [...decadeMap.entries()]
    .map(([k, arr]) => {
      const [decade, sex] = k.split("-") as [string, Sex];
      return {
        decade: Number(decade),
        medianYearsToPeak: Math.round(median(arr) * 10) / 10,
        meanYearsToPeak: Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10,
        count: arr.length,
        sex,
      };
    })
    .sort((a, b) => a.decade - b.decade || a.sex.localeCompare(b.sex));

  return { ym, yM, names, decades };
}

/* ------------------------------------------------------------------ *
 * Storage
 * ------------------------------------------------------------------ */

// Keep every single viz_payloads row well below D1's single-row / bound-param
// limits (e.g. /api/name-universe is ~1.8 MB JSON). Payloads larger than this
// split across `${key}#0`, `${key}#1`, ... with a tiny manifest at `key`.
export const MAX_PAYLOAD_CHUNK_CHARS = 750_000;

const UPSERT_VIZ_SQL = `INSERT INTO viz_payloads(key, payload, source_version, generated_at)
       VALUES(?1, ?2, ?3, ?4)
       ON CONFLICT(key) DO UPDATE SET
         payload = excluded.payload,
         source_version = excluded.source_version,
         generated_at = excluded.generated_at`;

// Computes one endpoint's response body straight from D1.
export async function computeVizPayload(db: D1Database, key: VizKey, ym: number, yM: number): Promise<unknown> {
  switch (key) {
    case "concentration":
      return buildConcentration(await collectConcentration(db), ym, yM);
    case "terminal-letters":
      return buildTerminalLetters(await collectTerminalLetters(db), ym, yM);
    case "suffix-waves":
      return buildSuffixWaves(await collectSuffixWaves(db), ym, yM);
    case "name-survival":
      return buildNameSurvival(await collectNameSurvival(db, yM), ym, yM);
    case "decades-summary":
      return buildDecadesSummary(await collectDecadesSummary(db, ym, yM), ym, yM);
    case "gender-crossings":
      return buildGenderCrossings(await collectGenderCrossings(db), ym, yM);
    case "name-universe":
      return buildNameUniverse(await collectNameUniverse(db), ym, yM);
    case "phoneme-families":
      return buildPhonemeFamilies(await collectPhonemeFamilies(db), ym, yM);
    case "peak-speed":
      return buildPeakSpeed(await collectPeakSpeed(db, yM), ym, yM);
  }
}

// Returns the stored payload only if it was built from the dataset currently
// being served. A mismatch (or a missing table, pre-migration) reads as absent.
export async function readVizPayload<T>(
  db: D1Database,
  key: VizKey,
  dataVersion: string,
): Promise<T | null> {
  if (!dataVersion) return null;
  try {
    const row = await db
      .prepare(`SELECT payload FROM viz_payloads WHERE key = ?1 AND source_version = ?2`)
      .bind(key, dataVersion)
      .first<{ payload: string }>();
    if (!row?.payload) return null;

    const parsed = JSON.parse(row.payload) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "__nv_chunks" in parsed) {
      const chunkCount = (parsed as { __nv_chunks?: unknown }).__nv_chunks;
      if (typeof chunkCount !== "number" || !Number.isInteger(chunkCount) || chunkCount <= 0) {
        return null;
      }

      const chunkMap = new Map<string, string>();
      const CHUNK_QUERY_BATCH = 80;
      for (let start = 0; start < chunkCount; start += CHUNK_QUERY_BATCH) {
        const end = Math.min(chunkCount, start + CHUNK_QUERY_BATCH);
        const batchKeys: string[] = [];
        for (let i = start; i < end; i++) batchKeys.push(`${key}#${i}`);
        const placeholders = batchKeys.map((_, idx) => `?${idx + 2}`).join(", ");
        const res = await db
          .prepare(`SELECT key, payload FROM viz_payloads WHERE source_version = ?1 AND key IN (${placeholders})`)
          .bind(dataVersion, ...batchKeys)
          .all<{ key: string; payload: string }>();
        for (const r of res.results ?? []) chunkMap.set(r.key, r.payload);
      }

      const parts: string[] = [];
      for (let i = 0; i < chunkCount; i++) {
        const chunk = chunkMap.get(`${key}#${i}`);
        if (typeof chunk !== "string") return null;
        parts.push(chunk);
      }
      return JSON.parse(parts.join("")) as T;
    }

    return parsed as T;
  } catch {
    return null;
  }
}

export async function writeVizPayload(
  db: D1Database,
  key: VizKey,
  payload: unknown,
  dataVersion: string,
  maxChunkChars = MAX_PAYLOAD_CHUNK_CHARS,
): Promise<void> {
  const raw = JSON.stringify(payload);
  const now = new Date().toISOString();

  if (raw.length <= maxChunkChars) {
    await db.prepare(UPSERT_VIZ_SQL).bind(key, raw, dataVersion, now).run();
    await db.prepare(`DELETE FROM viz_payloads WHERE key LIKE ?1`).bind(`${key}#%`).run();
    return;
  }

  const chunks: string[] = [];
  for (let i = 0; i < raw.length; i += maxChunkChars) {
    chunks.push(raw.slice(i, i + maxChunkChars));
  }

  // Write every chunk BEFORE updating the manifest so readers never observe
  // a manifest pointing at chunks from an older version or missing chunks.
  for (let i = 0; i < chunks.length; i++) {
    await db.prepare(UPSERT_VIZ_SQL).bind(`${key}#${i}`, chunks[i]!, dataVersion, now).run();
  }
  await db
    .prepare(UPSERT_VIZ_SQL)
    .bind(key, JSON.stringify({ __nv_chunks: chunks.length }), dataVersion, now)
    .run();

  const existing = await db
    .prepare(`SELECT key FROM viz_payloads WHERE key LIKE ?1`)
    .bind(`${key}#%`)
    .all<{ key: string }>();
  const prefixLen = key.length + 1;
  for (const row of existing.results ?? []) {
    const idx = Number(row.key.slice(prefixLen));
    if (!Number.isInteger(idx) || idx < 0 || idx >= chunks.length) {
      await db.prepare(`DELETE FROM viz_payloads WHERE key = ?1`).bind(row.key).run();
    }
  }
}

// What the endpoints call: stored payload if it is current, otherwise compute
// live. The fallback is slow (this is the query the table exists to avoid) but
// keeps every endpoint correct before the first publish and if a build fails.
export async function getVizPayload<T>(
  db: D1Database,
  key: VizKey,
  dataVersion: string,
  ym: number,
  yM: number,
): Promise<T> {
  const stored = await readVizPayload<T>(db, key, dataVersion);
  if (stored) return stored;
  return (await computeVizPayload(db, key, ym, yM)) as T;
}

// Builds and stores every payload. Each key is one row write, so a key becomes
// visible atomically and a failure part-way leaves the remaining endpoints on
// the live path rather than serving something half-built.
export async function publishVizPayloads(
  db: D1Database,
  ym: number,
  yM: number,
  dataVersion: string,
): Promise<VizKey[]> {
  if (!dataVersion) throw new Error("publishVizPayloads requires a non-empty dataVersion");
  const done: VizKey[] = [];
  for (const key of VIZ_KEYS) {
    const payload = await computeVizPayload(db, key, ym, yM);
    await writeVizPayload(db, key, payload, dataVersion);
    done.push(key);
  }
  return done;
}

// Carries payloads across a data_version bump that did not touch name_years —
// the diaspora recompute bumps it purely to bust edge caches. Without this they
// would all fall back to the live query until the next SSA ingest.
export async function revalidateVizPayloads(
  db: D1Database,
  oldDataVersion: string,
  newDataVersion: string,
): Promise<void> {
  if (!oldDataVersion || !newDataVersion) return;
  try {
    await db
      .prepare(`UPDATE viz_payloads SET source_version = ?2 WHERE source_version = ?1`)
      .bind(oldDataVersion, newDataVersion)
      .run();
  } catch {
    // Table not present yet; nothing to carry.
  }
}
