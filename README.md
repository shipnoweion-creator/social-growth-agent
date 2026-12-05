# Social Growth Agent (`sga`)

A human-in-the-loop social growth assistant for small clothing brands.
First user: **TheVaultHouse** — <https://shopvaulthouse.com>.

Social Growth Agent watches public trend signals, scores them against your
brand, drafts posts with an LLM, runs every draft through a **deterministic
policy gate**, and puts it in a **human review queue**. Nothing publishes
without earning trust first (see the trust ladder below).

## Core rules (non-negotiable, enforced in code)

- **Official APIs and permitted public feeds only.** Meta Graph API, Postiz,
  public RSS/Atom feeds, Google Trends RSS, and your own store's JSON-LD.
  Zero logged-in scraping.
- **Zero automated commenting on third-party posts.** Ideas that would mean
  commenting on someone else's post are routed to a **Copy-and-Open assisted
  queue**: a human copies the suggested text, opens the link, and posts it
  themselves.
- **Zero individual demographic or gender inference or storage.** Audience
  data is aggregate-only (follower counts, mean engagement rates, content
  themes).
- **Every action is audited** — SQLite `audit_events` table plus an
  append-only JSONL log.

## Quickstart

```bash
pnpm install
cp config/sga.example.yaml config/sga.yaml   # then edit brand, keywords, caps
cp .env.example .env                          # fill in only what you use
pnpm sga init                                 # creates the DB, prints your setup
pnpm sga analyze-brand                        # read your store (robots.txt-compliant)
pnpm sga track-trends                         # pull trend sources
pnpm sga find-opportunities                   # score trends against the brand
pnpm sga draft                                # LLM drafts + policy gate
pnpm sga review list                          # see the queue
pnpm sga review approve 1                     # human decision
pnpm sga publish --draft 1                    # publish an approved draft
pnpm sga serve                                # dashboard: http://127.0.0.1:4173
```

Out of the box everything runs on **deterministic mock adapters** — no keys
needed for a full dry run. Switch adapters in `config/sga.yaml` when you're
ready: Instagram via `graph` (Meta Graph API) or `postiz` (self-hosted
Postiz), LLM via `openai` or `gemini`.

## CLI reference

| Command | What it does |
| --- | --- |
| `sga init` | Create `config/sga.yaml` from the example if missing; initialize + migrate the DB |
| `sga analyze-brand` | Crawl the brand store (robots.txt + JSON-LD), refresh the brand profile |
| `sga track-trends` | Pull RSS, Google Trends, and IG hashtag sources; store observations + velocity |
| `sga audience` | Aggregate audience stats for the brand account (aggregate only) |
| `sga find-opportunities` | Score trends vs. brand fit; third-party comment ideas go to the assisted queue |
| `sga draft [--opportunity <id>]` | Generate drafts for new opportunities; policy gate runs on each |
| `sga review list` | Show pending/approved drafts and the assisted queue |
| `sga review approve <id>` | Approve a draft (builds the trust-ladder streak) |
| `sga review reject <id>` | Reject a draft (resets the streak) |
| `sga publish --draft <id>` | Publish one draft (Phase 1: must be approved) |
| `sga publish --auto` | Phase 2 only: auto-publish policy-passed drafts within caps |
| `sga digest` | Email the daily digest, or write it to `logs/` when SMTP is unset |
| `sga report` | Print the status report |
| `sga serve` | Start the review dashboard |

Mutating commands are **cron-safe**: each takes a file lock
(`sga-<command>.lock` in the lock dir, default `/tmp`) and exits with code
75 if another run holds it. Overlapping cron jobs can never double-publish.

Example crontab (from `config/sga.yaml` → `schedule`):

```cron
0 */6 * * *  cd /opt/social-growth-agent && pnpm sga track-trends
30 */6 * * * cd /opt/social-growth-agent && pnpm sga find-opportunities && pnpm sga draft
0 8 * * *    cd /opt/social-growth-agent && pnpm sga digest
```

## Configuration

Two files, strictly separated:

- **`config/sga.yaml`** — everything non-secret, validated by a zod schema
  with defaults for every field: brand (name, store URL, tone, keywords),
  LLM provider, platform adapter + **daily post caps**, hashtag cap
  (default **5**), trust-ladder thresholds, trend sources, the IG hashtag
  budget (30 unique / 7 days), storage paths, dashboard host/port.
- **`.env`** — secrets only (see `.env.example`): `META_*`, `OPENAI_API_KEY`,
  `GEMINI_API_KEY`, `POSTIZ_*`, `SMTP_*`, plus runtime overrides
  `SGA_DASHBOARD_PORT` (default 4173), `SGA_DB_PATH`, `SGA_LOCK_DIR`,
  `SGA_AUDIT_JSONL`.

**`config/blocklist.yaml`** — sensitive topics and banned phrases. The
policy gate rejects any draft that touches them.

### The policy gate (deterministic — no LLM involved)

A draft is policy-rejected, with the exact violations stored, when it:

1. carries more hashtags than the cap (default 5, counting inline `#tags`),
2. is promotional but lacks an FTC disclosure (`#ad`, "paid partnership",
   "sponsored", …),
3. matches a blocklist phrase or sensitive topic, or
4. is a near-duplicate of an existing draft/publication (trigram Jaccard
   similarity ≥ 0.72).

## The trust ladder

- **Phase 1 — human approval for everything.** A draft publishes only after
  a person approves it in the review queue (CLI or dashboard).
- **Graduation to Phase 2** requires, all at once: `consecutiveApprovals`
  approvals in a row (default 10; a rejection resets the streak) **and** no
  more than `maxViolationsInWindow` policy violations (default 0) inside
  the rolling `windowDays` window (default 14).
- **Phase 2 — auto-publish within caps.** Policy-passed drafts may publish
  automatically, still bounded by the per-platform daily cap.
- **Auto-demotion is instant**: any policy violation, or an error spike
  (default 3 publish errors in 24h), drops the account back to Phase 1.
- **Kill switch**: one toggle (dashboard or DB) halts ALL publishing in
  either phase, immediately. A human can also set the phase manually from
  the dashboard.

## Platform ToS & API matrix

Social Growth Agent uses official APIs and permitted public feeds only.
"Permitted" below means: what SGA does with that platform today.

| Platform | Integration | Status in SGA | Permitted use |
| --- | --- | --- | --- |
| Instagram | Meta Graph API (Instagram API with Facebook Login) | **MVP — implemented** (`graph` adapter; also via Postiz) | Publish own media posts (container → publish), read own account aggregates, IG Hashtag Search within the 30-unique-hashtags / 7-day budget |
| Pinterest | API v5 (official) | Adapter slot reserved (`PlatformAdapter`) | Planned: publish own Pins, read own board analytics — official API only |
| TikTok | TikTok API for Business / Content Posting API (official) | Adapter slot reserved | Planned: post own videos via the official posting flow with user consent — no scraping |
| Facebook | Meta Graph API (Pages) | Adapter slot reserved | Planned: publish to own Pages, read own Page insights — official API only |

On every platform: no logged-in scraping, no automated third-party
commenting, no per-person audience profiling. Third-party engagement ideas
always go to the human Copy-and-Open queue.

## Dashboard

```bash
pnpm sga serve   # http://127.0.0.1:4173
```

Server-rendered HTML + HTMX, mobile-friendly, no build step. Shows the
review queue (approve/reject), approved drafts (publish), the assisted
queue (copy text / open link / mark done), trust phase + streak, today's
publication count vs. cap, the kill switch, and manual phase control.
It binds **127.0.0.1 only** — if you need remote access, put your own
authenticated reverse proxy or tunnel in front of it.

## Docker

```bash
cp .env.example .env   # fill in
cp config/sga.example.yaml config/sga.yaml
docker compose up -d   # dashboard on 127.0.0.1:4173
docker compose run --rm sga node dist/apps/cli/index.js report
```

SQLite data and logs persist in `./data` and `./logs` volumes.

## Development

```bash
pnpm install
pnpm typecheck   # tsc, strict mode
pnpm test        # vitest — unit + integration, all adapters mocked
pnpm db:generate # regenerate drizzle migrations after schema changes
```

Tests cover scoring, the policy gate, the trust ladder, trigram similarity,
the IG hashtag budget, the audit ledger, the store crawler, and a full
end-to-end dry run (trend → opportunity → draft → approve → publish) on the
mock adapters.

## Data model

SQLite via `better-sqlite3` + drizzle-orm (WAL mode, foreign keys on;
dialect kept portable for a future Postgres move). Tables: `accounts`,
`brand_profiles`, `trends`, `opportunities`, `drafts`, `publications`,
`audit_events`, `trust_state`, `assisted_queue`, `hashtag_budget`.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Eion Powell / TheVaultHouse.
