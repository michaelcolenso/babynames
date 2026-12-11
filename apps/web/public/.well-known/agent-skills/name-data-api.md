# NobodyNamed Name Data API

Retrieve US baby name popularity data from Social Security Administration records spanning 1880 to 2025.

## Base URL

`https://nobodynamed.com`

## Authentication

None. All endpoints are public.

## Endpoints

### Search names
`GET /api/search?q={prefix}&limit=10`

Returns up to `limit` (1–25, default 10) autocomplete suggestions for names beginning with `prefix` (minimum 2 characters).

**Response** (JSON):
```json
{
  "q": "Mich",
  "results": [
    { "name": "Michael", "name_lower": "michael", "sex": "M", "peak_year": 1957, "peak_count": 92777 }
  ]
}
```

---

### Full name timeseries
`GET /api/name/{name}`

Returns complete yearly birth count data for the dominant sex (plus `other` when present), trend classification, and metrics.

**Parameters:** `name` is case-insensitive.

**Response** (JSON):
```json
{
  "name": "Jennifer",
  "sex": "F",
  "ym": 1880,
  "yM": 2025,
  "series": { "1955": 18, "1956": 42 },
  "other": { "sex": "M", "series": { "1974": 48 } },
  "status": "endangered",
  "displayStatus": "Endangered",
  "peakYear": 1974,
  "peakCount": 48655,
  "declinePct": 98
}
```

**Status values:** `rising` | `stable` | `declining` | `endangered` | `extinct`

---

### Site metadata
`GET /api/meta`

Returns top-10 names per year, total births per year, and year range.

---

### Collections
`GET /api/landing/{kind}`

Returns curated name lists by classification. `kind`: `extinct` | `endangered` | `rising` | `comeback`

---

### Birth year roster
`GET /api/year/{year}`

Top names for a given birth year (1880–2025).

---

### Decade roster
`GET /api/decade/{decade}`

Top names by decade. `decade` format: `1990s`, `2000s`, etc.

---

### Compare names
`GET /api/compare?names=A,B,C`

Side-by-side yearly series for 2-3 names.

---

### Trajectory twins
`GET /api/twin/{name}?sex=M|F`

Names whose popularity arc over time is most similar to `{name}` (cosine similarity on yearly counts). Returns top 5 matches.

---

### Year-over-year movers
`GET /api/movers/{year}`

Rank changes for the top 100 names of each sex vs. the prior year: gainers, losers, and new entrants.

---

### Name enrichment profile
`GET /api/enrichment/{name}?sex=M|F`

Precomputed demographic and cultural profile: estimated living population, median age, popularity wave shape, cultural catalysts (events/media tied to spikes), historical demographic profiles by era, and regional anomalies (states where the name over-indexes).

---

### Name diaspora
`GET /api/diaspora/{name}?sex=M|F`

Precomputed geographic spread: origin state, origin year, national peak year, the states that broke out and the year each did (`spread`), and the states that never did (`neverAdopted`).

A state "breaks out" in a year when its rate for the name is clearly above the national rate. `neverAdopted` means "never broke out", not "no births": a large state can have thousands of bearers and still be listed. Names first recorded nationally in 1910 or earlier (before state data begins) list all 51 states because no origin can be observed, and so does a name that no state ever broke out for.

---

### Debut names
`GET /api/debuts/{year}`

Every name appearing in SSA records for the first time in the given year.

## Name Classification

Classifications are computed at ingest time from SSA data:

| Status | Meaning |
|--------|---------|
| `rising` | Gaining share of total births year-over-year |
| `stable` | Holding position with low variance |
| `declining` | Losing share, still in active use |
| `endangered` | Near-zero recent counts, at risk of extinction |
| `extinct` | Zero births in the most recent years on record |

## Data Notes

- Source: U.S. Social Security Administration (public domain)
- Coverage: ~100,000 unique name/sex pairs, ~1.9M year/count data points
- SSA suppresses names with fewer than 5 births in a given year (those years are omitted)
- Data updates annually, typically in May

## Example Usage

```
# Look up the full history of the name "Hazel"
GET https://nobodynamed.com/api/name/Hazel

# Find names starting with "Th"
GET https://nobodynamed.com/api/search?q=Th

# Get currently rising names
GET https://nobodynamed.com/api/landing/rising
```
