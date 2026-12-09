# Namecalling — Content Briefs (Batch 1: 20 ideas)

Companion to `IDEAS.md`. These are net-new pitches (they do not repeat the live
posts or the existing backlog). Each brief follows the same template so it can
be handed straight to a writer.

**How to read a brief**

- **Hook** — the lede, in house voice: lead with a stark number.
- **Claim** — the one sentence the piece has to earn.
- **Data lever** — the exact tables/columns/helpers it pulls. This is the moat.
- **Outline** — section beats.
- **Visual** — the single must-have graphic or interactive.
- **Intent** — the search/culture demand it serves.
- **Cunning play** — why it wins: distribution, franchise, link-bait, defense.
- **Links** — internal destinations to wire in.
- **Caveats** — honesty obligations; where the data can't support the claim.
- **Effort** — build cost (Low / Medium / High) and target length.

Shared references: `packages/shared/src/enrich.ts` (narrative archetypes),
`packages/shared/src/enrichment-compute.ts` (wave topology, age quantiles,
`playgroundDensity`), `packages/shared/src/d1-queries.ts` (momentum queries),
`data/manual/life-table.csv` (actuarial survivorship).

---

## The Crystal Ball
*Nobody in this space predicts anything. We can, because we have the math.*

### 1. The American Name Doomsday Clock

- **Slug:** `name-doomsday-clock`
- **Hook:** "Linda has a date. So does half your grandmother's phone book."
- **Claim:** Every fading name has a computable year it falls below the SSA's five-birth reporting floor — publish that year, per name, as a live countdown.
- **Data lever:** `name_momentum` (`direction='fading'`, `eta_year`, `y1..y5`, `momentum`) already stores "estimated below floor by &lt;year&gt;"; back it with `name_years` tails and `names.status='endangered'`. The renderer hook already exists in `render-momentum.ts`.
- **Outline:** (1) What "death" means in this dataset — the floor, not zero. (2) The clock: soonest to die / already dying / still defying. (3) Three named profiles with their dates. (4) The already-dead (`status='extinct'`). (5) Method + uncertainty.
- **Visual:** live sortable table (reuse the `/fading` component) behind a big three-name countdown hero.
- **Intent:** "when will X go extinct," "is X still used," "rarest names."
- **Cunning play:** a recurring, screenshot-able *object*, not a post — refreshes every May, earns links, and every name page can point at it.
- **Links:** `/fading`, `/name/X/`, endangered landing.
- **Caveats:** `eta_year` is a trend extrapolation, not a promise; floor ≠ zero. State confidence explicitly.
- **Effort:** Medium (data exists; needs a live page). ~1,200 words of chrome around the tool.

### 2. Name Futures: The 2027 Forecast Board

- **Slug:** `name-futures-2027`
- **Hook:** "We are publishing our 2027 predictions now — so you can grade us later."
- **Claim:** Pre-register five categories of forecast before the SSA drop: biggest riser, biggest faller, highest debut, first extinction, first revival.
- **Data lever:** `name_momentum` (`momentum`, `eta_year`, five-year window), the shape/threshold logic in `enrich.ts` and `enrichment-compute.ts`, plus `names.growth_x`.
- **Outline:** (1) Why pre-register instead of post-hoc narrate. (2) The board — 5 categories × several picks, each with the number that proves us right. (3) Method: five-year slope extrapolated, wave-topology filtered. (4) Scoring — how we grade ourselves when the data lands. (5) Past scoreboard (from year two).
- **Visual:** prediction cards with arrows, plus a running "prediction ledger" table.
- **Intent:** "biggest baby name trends 2027," "new baby names," SSA-drop searches.
- **Cunning play:** pre-registration is trust and citation bait; it's an annual franchise with a built-in press hook every May.
- **Links:** `/emerging`, `/fading`, `/name/X/`.
- **Caveats:** label confidence bands; SSA suppresses &lt;5 births, so debuts have a detection floor.
- **Effort:** Medium; reusable yearly.

### 3. The Hundred-Year Rule

- **Slug:** `hundred-year-rule`
- **Hook:** "Your great-grandmother's name is due back in 2038."
- **Claim:** Revivals are quasi-periodic; measure the gap between each name's first peak and its re-peak, derive the typical lag, then list the dormant names now "due."
- **Data lever:** the `revival` detector in `enrich.ts` (`prePeakYear`, `peakYear`, `gap`), full series in `name_years`, and `name_enrichment_profiles.median_age` for texture.
- **Outline:** (1) The observation (the vintage revival is real). (2) Measuring the lag distribution across all revival-shaped names. (3) The rule — the median gap. (4) The "due" list: names at the right age. (5) A per-name revival date.
- **Visual:** dot plot of revival gaps + a per-name timeline marking peak → valley → return.
- **Intent:** "old-fashioned names coming back," "vintage baby names," "will X come back."
- **Cunning play:** answers a personal, high-emotion question and is lookup-able; evergreen; turns a live post (The Great Vintage Revival) into a universal law.
- **Links:** `/name/X/`, decade hubs.
- **Caveats:** revival is a pattern, not a guarantee; separate true `revival` shape from single-year noise.
- **Effort:** Medium.

---

## The Unclaimed Tables
*Data no competitor can copy — currently only used as page widgets, never as editorial.*

### 4. Every Name Has a Doppelgänger

- **Slug:** `name-doppelganger`
- **Hook:** "Somewhere in America, a stranger's name has lived your name's exact life."
- **Claim:** Every name has a statistical twin — a name whose birth history tracked it almost perfectly. Publish the directory and make it a shareable lookup.
- **Data lever:** `name_shadow_matches` (`name`, `shadow_name`, `year`, `input_count`, `shadow_count`, `diff`) for the snapshot twin; extend to *lifetime* twins by correlating full `name_years` series.
- **Outline:** (1) The concept — a name is a curve, and curves rhyme. (2) Snapshot vs lifetime twins. (3) The uncanny matches (diff ≈ 0) and cross-sex pairs. (4) Find yours — the interactive. (5) What the twins reveal (sound clusters, hidden families).
- **Visual:** interactive twin lookup reusing the existing `/shadow/:name/:year/` route + a share card.
- **Intent:** novelty/share; adjacent to "how many people are named X."
- **Cunning play:** a mechanic that literally only exists here; the share card is a built-in viral loop and drives traffic to thousands of name pages.
- **Links:** `/shadow/:name/:year/`, `/name/X/`.
- **Caveats:** twin = similar curve, not shared cause; say so plainly.
- **Effort:** Medium (snapshot table exists; lifetime twins + share card are new).

### 5. The Names That Move in Lockstep

- **Slug:** `names-in-lockstep`
- **Hook:** "Nobody told parents to pick these names together. They did anyway."
- **Claim:** Correlate every name's yearly series to expose hidden bundles — biblical blocs, nature blocs, the -aden empire, a Latino mass.
- **Data lever:** full series in `name_years` (correlation matrix over normalized curves), filtered by `name_enrichment_profiles.wave_topology` and minimum volume to avoid small-count noise.
- **Outline:** (1) The discovery — names travel in packs. (2) The biggest bloc. (3) Cross-sex blocs. (4) The loners (genuinely uncorrelated names). (5) What lockstep predicts — if one rises, who's next.
- **Visual:** correlation network, plus small-multiples of one bloc's normalized curves.
- **Intent:** powers the "names like X" cluster (~70 queries) as a recommendation engine.
- **Cunning play:** un-replicable without the full sparse series; original analysis; feeds discovery product.
- **Links:** related-names module, `/name/X/`.
- **Caveats:** correlation ≠ shared cause; require a minimum count floor per series.
- **Effort:** High (new aggregate).

### 6. The Prime Movers: The 100 Events That Named America

- **Slug:** `prime-movers`
- **Hook:** "One miniseries, one movie joke, one hurricane — ranked by how many real babies each one named."
- **Claim:** Rank every entry in the catalyst ledger by impact to produce the definitive culture → name list.
- **Data lever:** `name_catalysts` (`catalyst_title`, `catalyst_type`, `trigger_year`, `impact_score`, `description`) paired with before/after deltas from `name_years`.
- **Outline:** (1) The ledger. (2) Top 10 by impact. (3) The single biggest event. (4) Category champions — movie / TV / music / sports / literature / politics / internet. (5) The duds: events that changed nothing.
- **Visual:** ranked bar chart of impact + a before/after sparkline per event.
- **Intent:** entertainment/culture searches; heavy share surface.
- **Cunning play:** the umbrella ranking every future cultural story links back to; textbook press-bait.
- **Links:** `/name/X/`, related catalyst pages.
- **Caveats:** document `impact_score` semantics; where causality is thin, hedge to "coincided with."
- **Effort:** Medium.

---

## Superlatives With Teeth

### 7. Terminal Velocity: The Fastest-Falling Names in History

- **Slug:** `terminal-velocity`
- **Hook:** "No name has ever fallen faster than ___."
- **Claim:** Rank peak-to-trough collapse speed to crown the steepest fall on record.
- **Data lever:** the `cliff-diver` shape in `enrich.ts` (`peakYear`, `dropPct` — 75%+ within five years), confirmed against `name_years`.
- **Outline:** (1) The metric — decline per year, not total drop. (2) The top 10. (3) The champion's story. (4) Fast rise vs fast fall. (5) What causes a cliff (meme, brand, season finale).
- **Visual:** trajectory chart with the champion highlighted; small multiples for the top 10.
- **Intent:** superlative/argument searches.
- **Cunning play:** one clear winner = argument-starter; recycles the Flash Floods chart system for cheap production.
- **Links:** `/name/X/`, Flash Floods post.
- **Caveats:** normalize by peak size so tiny names don't win on noise.
- **Effort:** Low–Medium (archetype already computed).

### 8. The 145-Year Club

- **Slug:** `145-year-club`
- **Hook:** "These names have ranked in the top 100 every single year since 1880."
- **Claim:** Identify the immortals — names with 145 consecutive years of top-100 presence — and measure their floor and ceiling.
- **Data lever:** `name_rankings_by_year` (`year`, `sex`, `rank`, `name`, `count`) with `names.first_year`/`last_year` for gating.
- **Outline:** (1) The club. (2) The immortals' chart. (3) The near-misses (who fell out by a year). (4) Why they persist (sound, faith, royalty). (5) The newest inductee.
- **Visual:** rank-over-time "ride" chart for club members, 1880–2025.
- **Intent:** "classic names," "most popular names ever."
- **Cunning play:** a permanent internal-link hub; the most durable evergreen on the site.
- **Links:** `/name/X/`, `/names/` index.
- **Caveats:** define "top 100" precisely; ranks are per sex.
- **Effort:** Low.

### 9. The Lazarus Names

- **Slug:** `lazarus-names`
- **Hook:** "These names went extinct, then came back."
- **Claim:** Some names vanish from the record, stay gone for decades, and return — the comeback is a distinct, nameable phenomenon.
- **Data lever:** `enrich.ts` `revival` shape (`prePeakYear`, `peakYear`, `gap`) plus real series gaps in `name_years`; `ghost` shape for the still-dead.
- **Outline:** (1) What counts as a comeback. (2) The resurrected. (3) The longest silence on record. (4) Why some return (Zelda after *Breath of the Wild*). (5) The still-dead.
- **Visual:** gap charts — two humps with the flat valley labeled.
- **Intent:** "names coming back," "dead names revived."
- **Cunning play:** emotionally resonant and it inverts our own extinction lane, proving we see the whole graph.
- **Links:** `/name/X/`, `/emerging`.
- **Caveats:** SSA floor gaps aren't literally zero births — label them as "below reporting."
- **Effort:** Low–Medium.

### 10. Hapax: The Names America Used Exactly Once

- **Slug:** `hapax-names`
- **Hook:** "In 145 years of American records, these names were a one-time event."
- **Claim:** Find the hapax legomena of naming — names that appear in exactly one birth-year — and profile the loneliest.
- **Data lever:** `name_years` grouped by `name_id` where the count of distinct years = 1, joined to `names`.
- **Outline:** (1) What a hapax is. (2) The loneliest (count, year). (3) The pattern — immigration, misprint, invention. (4) The near-hapax (twice only). (5) A single person, remembered only by a database.
- **Visual:** a wall of the names with a few highlighted; a "loneliest names" card.
- **Intent:** curiosity, "rarest name in the US."
- **Cunning play:** poignant, easily shared, and a light palate-cleanser between heavy data posts.
- **Links:** `/name/X/` where pages exist, rarest landing.
- **Caveats:** SSA reports only ≥5 births, so a "hapax" is a one-year ≥5 spike, not a literal single birth — be precise.
- **Effort:** Low (one query).

### 11. The Most Boring Names in America

- **Slug:** `most-boring-names`
- **Hook:** "Some names have never had a single dramatic year. That's the point."
- **Claim:** The flattest trajectories on record — sustained, low-variance, still in common use — are the rarest shape of all.
- **Data lever:** coefficient-of-variation over `name_years`, plus `name_enrichment_profiles.wave_topology` in (`Plateau`, `Steady Wave`) and a volume floor.
- **Outline:** (1) Defining boring — say it with a metric. (2) The flattest 20. (3) Why flatness is rare. (4) The anti-boring (link to one-hit wonders). (5) In defense of the unremarkable name.
- **Visual:** flatline sparklines beside the wild ones; a "drama index" scatter.
- **Intent:** relatable, high-share.
- **Cunning play:** counterintuitive, funny, and "your name is statistically unremarkable" is a share trigger.
- **Links:** `/name/X/`, One-Hit Wonder Names.
- **Caveats:** "boring" is editorial framing, not a judgment; show the metric so it reads as a compliment.
- **Effort:** Low–Medium.

---

## Culture, Identity & Power

### 12. The Presidential Name Index

- **Slug:** `presidential-name-index`
- **Hook:** "Two presidents named their era. The other 43 barely moved a baby."
- **Claim:** Score every president by the bump their election (or death) gave their first name.
- **Data lever:** `name_catalysts` (`catalyst_type='politics'`, `trigger_year`) plus a curated president list, checked against `name_years` around each inauguration.
- **Outline:** (1) The index. (2) Biggest bumps — Woodrow, Grover, Dwight, Franklin, Barack. (3) The reversals (names that fell). (4) Why modern presidents move less (name diversity). (5) One table, one president, one number.
- **Visual:** sortable table + a sparkline per president centered on inauguration year.
- **Intent:** durable, election-season; history searches.
- **Cunning play:** reruns itself every four years, carries built-in authority, and is safe newsjacking.
- **Links:** `/name/X/`, decade hubs.
- **Caveats:** separate a genuine bump from a pre-existing trend; report rank as well as count.
- **Effort:** Medium.

### 13. The Androgyny Index

- **Slug:** `androgyny-index`
- **Hook:** "Some names belong to everyone. Here's the score."
- **Claim:** Build a unisex score from per-year sex shares and answer whether America is converging on gender-neutral naming or diverging.
- **Data lever:** dual-sex `name_years` series; a new index from the male/female share split; contrast with the one-way-street asymmetry.
- **Outline:** (1) The metric. (2) The most androgynous names ever. (3) The trajectory — converging or diverging? (4) The one-way street (boy→girl) as the counterforce. (5) Flash unisex names.
- **Visual:** scatter of male vs female share + a time series of the aggregate index.
- **Intent:** gender-neutral name searches; cultural evergreen.
- **Cunning play:** a timely cultural frame and a press hook; sets up the One-Way Street story as its sequel rather than a duplicate.
- **Links:** `/name/X/`, One-Way Street post.
- **Caveats:** SSA data is binary-coded M/F; acknowledge that limit up front.
- **Effort:** High (new aggregate).

### 14. The Soundtrack Effect

- **Slug:** `soundtrack-effect`
- **Hook:** "Rhiannon, Rosanna, Aaliyah, Delilah — songs that became birth certificates."
- **Claim:** Chart the names that spiked the year of a hit song, and whether the song or the artist moved them.
- **Data lever:** `name_catalysts` (`catalyst_type='music'`, `trigger_year`) cross-checked to `name_years`; optionally join a Billboard hits list for rigor.
- **Outline:** (1) The observation. (2) The biggest song-named bump. (3) Song titles vs artist names. (4) The resurrection — a song reviving a dead name. (5) The playlist table.
- **Visual:** song → name → spike table with sparklines; a "playlist" styled list.
- **Intent:** music nostalgia + names.
- **Cunning play:** every fan shares "their" song-name; anniversary- and awards-season-repeatable.
- **Links:** `/name/X/`.
- **Caveats:** attribute correctly; include hits that moved *nothing* for honesty.
- **Effort:** Medium.

### 15. The Spanish Century

- **Slug:** `spanish-century`
- **Hook:** "In 1990, no Spanish-origin name was in the national top 20. Now look."
- **Claim:** Trace how Latino naming moved from regional to national, the names leading it, and the map of its advance.
- **Data lever:** `name_states`, `name_regional_anomalies` (`location_quotient`), and `name_diaspora` (`origin_state`, `spread_json`, `diffusion_years`), over `name_years` national series.
- **Outline:** (1) The arc. (2) The leaders (Sofía/Sofia, Mateo, Angel, and the spelling split). (3) The map of advance. (4) The spelling story — accented vs unaccented. (5) What's next.
- **Visual:** paired/step map + national trajectory chart.
- **Intent:** high-volume Hispanic baby-name queries; demographic curiosity.
- **Cunning play:** a big sociology arc with strong regional and national sharing; the map-driven counterpart to Two Americas.
- **Links:** `/name/X/`, state hubs.
- **Caveats:** SSA has no ethnicity field — "Latino naming" must be inferred via geography/proxies. Say so explicitly and keep claims probabilistic.
- **Effort:** Medium–High.

---

## Geography & Roots

### 16. The States That Never Got the Memo

- **Slug:** `states-never-adopted`
- **Hook:** "Everyone in America was naming their daughter Emma. Six states never did."
- **Claim:** Mine `never_adopted` to show national hits that specific states refused, decade after decade — and the stubborn states that held out longest.
- **Data lever:** `name_diaspora` (`never_adopted`, `total_states`, `diffusion_years`, `origin_state`) with `name_states` counts and `us-states-map.ts` tile coordinates.
- **Outline:** (1) The premise. (2) The holdouts per famous name. (3) The stubborn states. (4) The late adopters. (5) The never-adopted map.
- **Visual:** statebin tile grid per name (reuse existing coords) + a "refusal index" leaderboard.
- **Intent:** regional pride/search; geography queries.
- **Cunning play:** a regional-sharing engine that turns a raw data field into headlines.
- **Links:** state hubs, signature-name post.
- **Caveats:** "never adopted" means never crossed the diaspora threshold — state that definition.
- **Effort:** Low–Medium.

---

## Product & Stunts
*High ceiling; worth the build.*

### 17. The Name Museum

- **Slug:** `name-museum`
- **Hook:** "A wing for every era. An exhibit for every name."
- **Claim:** Turn the database into an explorable museum — each name a small exhibit (era, cause of death, last sighting, resident population).
- **Data lever:** everything — `names`, `name_years`, `name_enrichment_profiles`, `name_catalysts`, `name_regional_anomalies`; each exhibit's copy auto-drafted from the `enrich.ts` archetypes (ghost, revival, dominant-era…).
- **Outline:** (1) The concept. (2) How one exhibit reads. (3) The rooms — era halls, the extinction room, the revival room. (4) How to visit. (5) Nominate a name.
- **Visual:** an interactive gallery plus SSR per-name exhibit pages.
- **Intent:** link magnet; brand-defining.
- **Cunning play:** SEO at scale wrapped in story — converts the whole DB into linkable exhibits that don't read as thin auto-pages *because* each has a unique narrative from `enrich.ts`.
- **Links:** `/name/X/` throughout.
- **Caveats:** editorial quality bar per exhibit; suppress any name without a distinct generated narrative to avoid thin content.
- **Effort:** High (product).

### 18. The Living Population Project

- **Slug:** `living-population-project`
- **Hook:** "How many people are named ___? We're the only ones who can answer."
- **Claim:** One page per top-1,000 name answering "how many people are named X" and "how old are they" — the questions no competitor handles well.
- **Data lever:** `name_enrichment_profiles` (`total_living_est`, `median_age`, `age_range_low/high`, `analysis_year`) + `data/manual/life-table.csv` survivorship.
- **Outline:** (1) The question nobody answers well. (2) How we estimate (births × survivorship). (3) The pages. (4) The leaderboard — biggest living populations. (5) Youngest and oldest.
- **Visual:** per-name living-population pyramid + a share card.
- **Intent:** the 25-query "how many people are named X" cluster and the 12-query "how old is X" cluster.
- **Cunning play:** the single most defensible moat, productized — built directly for live queries competitors cannot match.
- **Links:** `/name/X/`, Karen flagship.
- **Caveats:** it's an estimate, not a census — label the method and cite the life table on every page.
- **Effort:** High as a product; Medium for the hub + a starter set of pages.

### 19. The 2050 Time Capsule

- **Slug:** `2050-time-capsule`
- **Hook:** "We sealed our 2050 predictions. Here's what we're willing to be wrong about."
- **Claim:** Project American naming to 2050, lock the forecasts, and open them on a public schedule.
- **Data lever:** `name_momentum` trajectories, `wave_topology`, the top-10 share-of-births trend, and the geography/immigration series.
- **Outline:** (1) The bet. (2) The projections — top names, extinctions, first debuts. (3) Method + uncertainty bands. (4) How we'll be graded. (5) The unsealing schedule.
- **Visual:** a sealed "capsule" artifact + projected fan charts.
- **Intent:** PR, authority, citation.
- **Cunning play:** a durable, citable artifact that earns links for decades and signals confidence no competitor will match.
- **Links:** `/emerging`, `/fading`, the forecast board.
- **Caveats:** present as scenarios with explicit uncertainty, never as facts.
- **Effort:** Medium.

### 20. The Name Census (annual open-data drop)

- **Slug:** `name-census`
- **Hook:** "The data behind Namecalling, cleaned and open, once a year."
- **Claim:** Publish a clean annual slice of the dataset as a public "census of American names."
- **Data lever:** `names`, `name_years`, `year_totals`, plus the enriched aggregates (`total_living_est`, `median_age`).
- **Outline:** (1) What's in the drop. (2) How to cite it. (3) What it enables (teachers, journalists, students). (4) This year's highlights. (5) The annual commitment.
- **Visual:** a dataset preview + a "numbers of the year" summary card.
- **Intent:** authority, backlinks, academic/news citation.
- **Cunning play:** journalists and academics cite datasets — this buys durable authority and positions Namecalling as the *source*, not a site.
- **Links:** methodology page, data page.
- **Caveats:** licensing, SSA source attribution, and ongoing maintenance must be stated up front.
- **Effort:** Medium–High (data engineering + docs).

---

## Suggested production order

1. **Terminal Velocity (#7)** and **Hapax (#10)** — lowest effort, ready from existing queries.
2. **The Doomsday Clock (#1)** and **Every Name Has a Doppelgänger (#4)** — the two untapped tables; highest "genuinely new territory" signal.
3. **The 145-Year Club (#8)** — durable evergreen hub.
4. **The Presidential Name Index (#12)** and **The States That Never Got the Memo (#16)** — timely-ish and highly shareable.
5. **Name Futures (#2)** — stand up before the next May SSA drop.

## Cross-cutting rules

- Lead with a number; one inline visual; link out to `/name/X/`.
- Every superlative names a winner — argument is the point.
- Any estimate (`total_living_est`, `eta_year`, projections) gets a labeled method and an uncertainty note.
- Keep the binary M/F limitation of SSA data visible, especially in the identity pieces.
