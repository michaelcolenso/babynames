# NobodyNamed growth plan — December 20, 2026

## Bottom line

Almost nobody finds the site. Over the last 30 days it got about **190 visits from other websites**
(search engines plus Reddit). Most of the other recorded traffic is bots. Google sends about 40
visits a month, roughly where it was in June. Since the summer the site has gained thousands of
pages, more charts and new features, and none of that has brought visitors.

The problem is that people don't find the site, not what's on it. Building more pages won't fix
that. What will: get the site's numbers cited by the writers who already publish baby-name
stories, because those links are what help Google rank the site's 17,000 pages. The site has
one angle nobody else has, its own name: which names are disappearing.

## Where traffic stands (measured Dec 20, 2026)

| Measure | Value | Source |
|---|---|---|
| Visits from other websites, last 30 days | ~190 (Bing 50, Google 40, Reddit 40, DuckDuckGo 20, Yahoo 20, others 20) | Cloudflare Web Analytics; rounded to tens, so treat as approximate |
| All recorded visits, last 30 days | 6,710 | same |
| …of which on 5 pages hit in bot-like bursts (`/name/Ezra/`, `/name/Elmina/`, `/name/Felipe/`, `/name/Lailani/twin/`, `/name/Jaide/twin/`) | 4,490 | same |
| Desktop share of page loads | 88% (6,740 of 7,690) | same. Real visitors to the charts in July were mostly on phones (76 of 123), so this looks like bots too |
| Oct 7 – Nov 6 page loads from Chrome on Windows with no referrer | 25,280 of 26,680 | same. The October "spike" in the site's own analytics was bots |
| Visitors who viewed a second page, Dec 4–20 | 97 of 4,665 "landing" events (2%) | D1 `analytics_events` |
| Active newsletter subscribers | 5 | D1 `newsletter_subscribers` |
| Google clicks, June 2026 | ~70 in about 3 weeks | `docs/seo/2026-06-09-gsc-blog-demand.md` |
| Search Console now | **Unavailable**: no service-account key in this environment | `scripts/GSC-SETUP.md` |

Estimate, labelled as such: real human visits are probably 1,000–1,500 a month. The site's own
analytics are mostly counting bots, so don't use them as the growth measure. Use the
other-website visits in Cloudflare Web Analytics, plus Search Console clicks.

The MCP server is not an audience. In the last 30 days its heaviest callers were directory
health-checks (`glimind-probe` 1,034, `hostedmcp-liveness` 722, `mcpbeat` 707). The largest
real client was Claude Code, with 116 calls.

## Why

1. **No outside links.** A web search for "nobodynamed.com" returns nothing from the site. The
   searches the site should win, like "extinct baby names", are owned by Nameberry, BuzzFeed,
   Yahoo, Stacker and Mental Floss. Those outlets cite whoever handed them the data: Babbel,
   BabyCenter, Nameberry. NobodyNamed isn't on their radar.
2. **Lots of pages, few links.** Thousands of auto-generated pages on a young site with no
   links pointing to it is the situation Google ranks lowest.
3. **Effort went into features.** Decade hubs, the classroom tool, ownership tabs and spelling
   families were all built after the July plan. Over 90 days they recorded 29 classroom loads,
   53 ownership-tab changes and 8 spelling-family expansions.

## Plan, in priority order

### 1. Fix one credibility problem before anyone writes about the site *(decision needed)*

Six current top-100 names are labelled **"endangered"** on their pages, in the site's structured
data, and on `/endangered`: Michael (#21 in 2025), John (#23), David (#35), Christopher (#68),
Sarah (#90) and Robert (#92). The rule in `packages/shared/src/classify.ts` counts any name now
at or below 10% of its peak as endangered. A writer who checks `/name/Michael/` will see the #21
boys' name called endangered, and the site's other claims lose credibility with it.

Options:
- **(a, recommended)** Only call a name endangered if it is also rare now, e.g. outside the top
  1,000 or under a set number of births. Keep "down 91% from its 1957 peak" as a separate
  stated fact.
- (b) Keep the rule but rename the label on still-common names.

Either way it's a change to `classify()`, so every name has to be re-classified. CLAUDE.md
makes `classify()` the single source of truth and says ingest stores its results.

### 2. The "extinction countdown": one data story, offered to writers *(build + send)*

The data already exists (`name_momentum`, direction `fading`). For each fading name, draw a
straight line from its 2021 count to its 2025 count and extend it until it drops below 5 births,
the cutoff under which SSA leaves a name out of its public list. 24 of these names once had a
year with 1,000+ births. The full list is in
`docs/growth/2026-12-20-extinction-countdown.csv`.

| Name | Peak | 2021 → 2025 births | Projected to drop below 5 in |
|---|---|---|---|
| Wanda (F) | 7,713 in 1957; 281,214 in total | 36 → 20 | 2029 |
| Terri (F) | 8,783 in 1959 | 31 → 19 | 2030 |
| Debbie (F) | 19,540 in 1959 | 30 → 24 | 2038 |
| Bill (M) | 4,681 in 1947 | 23 → 18 | 2036 |
| Chelsey (F) | 2,880 in 1992 | 46 → 18 | 2027 |
| Aaden (M) | 1,269 in 2009 | 38 → 8 | **2026**, i.e. the data SSA should publish around May 2027 |

Steps:
1. Publish one page for writers to link: a blog post with the table, the method and a CSV
   download. Not built yet.
2. Send the pitch in Appendix A to the writers of the existing "extinct names" stories in
   Appendix B. **This is the cheap test:** about 10 emails, a few hours of your time.
3. Success means at least one write-up that links to the site within 4 weeks. Zero replies from
   10 means the angle or the site's credibility is the problem. Find out which before May.

Caveats to state every time:
- These are straight-line projections from noisy, small counts. Debbie went 30, 22, 29, 30, 24.
- "Below 5" means below SSA's reporting cutoff, not zero babies.
- The site's `/fading` cards say "est. below floor by {eta_year}". By the same straight-line
  method the drop happens the following year (Wanda: below 5 in 2029; the card says 2028).
  Fix the label before linking to it.

### 3. SSA release day, about May 2027 *(the biggest opening of the year)*

The national release is the one day newsrooms all write about baby names. Be first with the
angle nothing else covers: which names fell out of the list this year, and was the countdown
right? Three things must work before then:
- **Data load.** The weekly job can't download from SSA (403), so the load is manual: put the
  zip in R2 and call `POST /run`. Rehearse it on a preview before release day.
- **Fading/emerging lists.** `name_momentum` is calculated outside the repo. The migration
  says "see README for the refresh mechanism", but no README describes one, and no code in
  the repo writes `eta_year`. Without that code, `/emerging` and `/fading` stay on 2025 data
  after the release. The ETA formula matches all 24 rows above: `eta = 2025 + floor((y5 −
  5) / ((y1 − y5) / 4))`.
- **Prepared stories.** Write the release-day posts and pitches in April as templates, so
  publishing takes hours, not days.

### 4. Reddit *(your account, my drafts)*

r/namenerds is where the core audience talks about name trends, and Reddit already sends about
40 visits a month without any posting. Post the countdown as a discussion with the table in the
post itself, not only a link. Check each subreddit's rules on self-promotion and data posts
before posting; I haven't verified them.

### 5. Search, once Search Console is reachable

Search Console data decides what to fix next. Either put the service-account key at
`scripts/.gsc-service-account.json` (see `scripts/GSC-SETUP.md`) in a session that can read it,
or export the last 6 months of Performance → Pages and Queries and share the CSVs. The June
findings (page-one rankings with almost no clicks) are six months old and need re-checking
before acting on them.

### Stop doing

- New page types, charts or on-site features, until visits from other websites grow. The site
  has plenty to show; the problem is that nobody arrives.
- Treating the MCP server or the newsletter as growth channels for now. Neither has an audience
  to grow.

## Targets and when to stop

The measure that counts: **visits from other websites per month** in Cloudflare Web Analytics,
plus Search Console clicks. Baseline: ~190 a month.

| Checkpoint | Target (a goal, not a forecast) |
|---|---|
| Feb 15, 2027 | At least 1 editorial link from the countdown pitch |
| Apr 30, 2027 | 500+ visits a month from other websites; release-day load rehearsed |
| Jun 30, 2027 | 2,000+ visits a month from other websites; 3+ editorial links |

**Stop condition:** if on June 30, 2027 the site has fewer than 1,000 visits a month from other
websites and fewer than 3 editorial links, stop new work on it, keep it on maintenance, and
spend the time elsewhere. That gives it one full SSA release season to prove the angle.

## Decisions only you can make

1. How to fix the "endangered" label (option a or b above).
2. Go-ahead to publish the countdown post (merging its PR deploys it).
3. Sending the pitches and Reddit posts. They go out under your name and accounts.
4. Search Console access, either the key or exported CSVs.

---

## Appendix A — pitch draft (to send as you, after the countdown post is live)

**Subject:** Data: the once-common names closest to vanishing from the SSA baby-name list

Hi {first name},

I read your piece on {their story}. I run NobodyNamed, which tracks every name in the Social
Security Administration's baby-name data back to 1880.

We worked out which once-common names are closest to dropping out of the SSA's public list.
SSA only publishes a name if at least 5 babies of one sex got it that year, so below that a name
disappears from the data. On a straight line from the last five years:

- **Wanda**: 7,713 baby girls in 1957 and 281,214 since 1880. Down from 36 in 2021 to 20 in
  2025; drops below 5 in 2029.
- **Terri**: 8,783 in 1959, 19 in 2025; below 5 in 2030.
- **Debbie**: 19,540 in 1959, 24 in 2025. Falling more slowly; around 2038.
- **Aaden**, a 2009-era spelling with 1,269 births that year, had 8 in 2025. It's on course to
  drop out of the 2026 data SSA publishes next spring.

Full list of 24 names with year-by-year counts and the method: {link}. Happy to pull other
cuts: a specific name, a state, or a decade. Every figure comes from SSA's public files.

{sign-off}

## Appendix B — who to pitch first

The writers behind existing stories on this topic. Pitch the person who wrote each one (check
the byline on the page). Found by web search on Dec 20, 2026; I haven't confirmed who wrote
each piece or whether they still work there.

- Mental Floss — "baby names at risk of going extinct 2025": https://www.mentalfloss.com/baby-names-at-risk-of-going-extinct-2025 (has a year in the title, so a 2026 update is plausible)
- Stacker — "30 classic baby names that are going extinct": https://stacker.com/stories/family/30-classic-baby-names-are-going-extinct
- Yahoo Parenting — "names on the verge of extinction": https://www.yahoo.com/parenting/names-on-the-verge-of-extinction-113444323031.html
- BuzzFeed — "once-popular baby names that are extinct": https://buzzfeed.com/mikespohr/once-popular-baby-names-that-are-extinct
- ParentMap — "baby names going extinct": https://www.parentmap.com/article/baby-names-going-extinct
- AOL — "vintage baby names from the 1960s going extinct": https://www.aol.com/vintage-baby-names-1960s-going-100200333.html
- Brit + Co — "extinct baby names": https://www.brit.co/extinct-baby-names-that-sound-hilarious-today/
- Nameberry — "extinct baby names" (a competitor, but its blog links to data): https://nameberry.com/blog/extinct-baby-names
