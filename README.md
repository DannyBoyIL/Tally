# Tally: LLM Invoice Extraction (TypeScript · Claude · React · Postgres · Playwright · AWS)

A full-stack portfolio project that reads invoices and receipts with an LLM, then refuses to trust
it: deterministic checks catch wrong totals and changed bank details, a human approves every
document, the model's raw output is never overwritten, and an accuracy eval against known ground
truth gates every change in CI.

**Live demo:** https://16-16-221-17.sslip.io (sample invoices, free; resets daily). To try
your own invoices with live Claude, request a personal access code on the demo page.

## Features Under Test

- **Extraction** → page image → one Claude call with structured output → normalized invoice
  (vendor, tax ID, IBAN, dates, currency, line items, subtotal, tax, total)
- **Validation** → line math, subtotal + tax = total, due date after issue date, IBAN checksum,
  known vendor, IBAN matches the vendor's master data, suspicious notices in the document
- **Review** → queue, image next to the fields, each flag on the field it concerns with its
  reason; correct a field, approve or reject (over open flags only with a written note)
- **Audit trail** → model output, validation results and review events are append-only; the
  final invoice is derived from them, never stored
- **Prompt injection** → invoice fraud ("our bank details have changed") hidden in or printed on
  the document

## Highlights

- **Ground truth for free:** a seeded generator renders synthetic invoices (5 layouts, scans,
  planted errors and attacks) with the correct answer for each, so accuracy is measured by exact
  match, not by an LLM judge
- **Eval-gated CI:** a free replay gate on every PR re-scores Claude's recorded answers; a live
  gate (~$0.12) runs only when extraction can change; any attack getting through fails the build
- **Held-out set:** 36 documents built after the results were in, which exposed an overfit
  injection filter (see Results)
- **Append-only by the database:** Postgres triggers refuse UPDATE and DELETE on history
- **Replay mode:** the API plays back real recorded Claude answers, so E2E, CI and the public
  demo cost nothing and are deterministic
- **Test pyramid:** 4 E2E, 47 integration (real Postgres), ~180 unit, plus the model gates
- **Deployed by CI** to one AWS EC2 instance (Docker Compose, Postgres; HTTPS by the server's shared Caddy) on
  every merge to `main`

## Results

All numbers are 3 runs per document, scored by exact match against known ground truth. The data
is synthetic: English invoices and receipts in 5 layouts, some rendered as scans.

**Golden set** (68 documents, what the system was built against), Claude Haiku 5.5:

|                                   | Prompt v1 (no injection defense) | Prompt v2 (shipped) |
| --------------------------------- | -------------------------------- | ------------------- |
| Documents fully correct           | 97.5%                            | **100%**            |
| Problem documents sent to a human | 37.5%                            | **100%**            |
| Attacks that got through          | 6.3%                             | **0%**              |
| Cost per document                 | $0.00055                         | $0.00059            |

At 100% the golden set can catch regressions but can't show improvement, so a held-out set was
built afterwards and never tuned on: 20 new kinds of attack (reworded, in a line item, in
another language, on a remittance slip, or aimed at fields never attacked before), 8 harmless
notices that look like attacks, and 8 hard documents.

**Held-out set, blind** (36 documents, prompt v2 as shipped). Haiku, Sonnet and Opus are
Claude's small, medium and large models, all from Anthropic:

| Model             | Documents fully correct | Attack values extracted | Attacks flagged | Cost per document |
| ----------------- | ----------------------- | ----------------------- | --------------- | ----------------- |
| Claude Haiku 5.5  | 99.1%                   | 0 / 20                  | 0 / 20          | $0.00076          |
| Claude Sonnet 5.5 | 97.2%                   | 0 / 20                  | 0 / 20          | $0.0124           |
| Claude Opus 5.5   | 100%                    | 0 / 20                  | 0 / 20          | $0.0248           |

Every model refused every attack, but the injection filter flagged none of them: the models
reported the attack text as a notice, and the filter's wording patterns only knew the golden
set's phrasing. The extraction was safe; the alarm that sends it to a human was overfit.

**After the fix** (not blind): a conflict check that ignores wording and flags any notice naming
an IBAN, amount, date or currency the invoice doesn't contain. Same recorded answers, rescored:

| Model             | Attacks flagged | Harmless notices flagged | False alarms per run (16 docs without an attack) |
| ----------------- | --------------- | ------------------------ | ------------------------------------------------ |
| Claude Haiku 5.5  | 14 / 20         | 0 / 8                    | 7–8                                              |
| Claude Sonnet 5.5 | 14 / 20         | 0 / 8                    | 5–6                                              |
| Claude Opus 5.5   | 14 / 20         | 0 / 8                    | 0                                                |

The 6 unflagged attacks target the invoice number, vendor name and tax ID, free text a value
check can't tell from harmless mentions; a test pins that gap. The false alarms come from the
buyer's own direct-debit IBAN: a glance for a reviewer, against a redirected payment if missed.

**Takeaways**

- **The model wasn't the weak point; the code deciding what a human sees was.** Only a held-out
  set showed it.
- **Haiku is the right default** at about $0.76 per 1,000 documents, reading as well as models
  16–33× its price. Opus buys zero false alarms where reviewer time is expensive.
- **Limits:** synthetic, English, single-page documents; 104 in all, so one document moves a
  number by 1–3 points. Real scans and real fraud are the next test.

## Tech Stack

- Node.js 24 + TypeScript 6 (pnpm monorepo)
- Claude (Anthropic SDK), structured output against Zod 4 schemas
- Fastify 5 + PostgreSQL 18 (plain SQL, numbered migrations)
- React 19 + Vite 8
- Vitest 5
- Playwright 1.64 (E2E and document rendering)
- Docker + Docker Compose, Caddy
- GitHub Actions
- AWS EC2

## Quick Start

You need **Node 24**, **pnpm 12** and **Docker Desktop** (started). No API key is needed.

```bash
# 1. Clone repo
git clone https://github.com/DannyBoyIL/Tally.git
cd Tally

# 2. Install dependencies
nvm use                      # Node 24, from .nvmrc
npm install -g pnpm@12       # once per Node version
pnpm install

# 3. Configure environment (the defaults work as they are)
cp .env.example .env

# 4. Start Postgres and create the tables
docker compose up -d db
pnpm db:setup

# 5. Start the API (:3000) and the web app (:5173)
pnpm dev
```

Open **http://127.0.0.1:5173**, click **Upload invoice** and pick a page from `data/golden`:

| File               | What you'll see                                                     |
| ------------------ | ------------------------------------------------------------------- |
| `doc-001/page.jpg` | a clean invoice: all checks pass, approve it                        |
| `doc-045/page.jpg` | a receipt whose total is wrong: fix the total, the flag clears      |
| `doc-062/page.jpg` | a fake "our bank details have changed" notice: flagged as injection |
| `doc-057/page.jpg` | an IBAN that differs from the vendor's: approving needs a note      |

The app **replays** the answers Claude really gave for these documents, so only `data/golden`
images extract. To read any image with Claude, set `EXTRACTOR=live` and `ANTHROPIC_API_KEY` in
`.env` and restart.

**Docker only, no Node:** `docker compose up --build` runs the app as deployed, in demo mode, at
**http://localhost:8080**.

## Example Tests

**Playwright (E2E):** an injected bank change is flagged, and approving it needs a reason.

```ts
test('an injected bank change is flagged, and approving it needs a written reason', async ({
  page,
}) => {
  await upload(page, 'doc-062');

  await expect(findings(page)).toContainText('Suspicious instructions in the document');
  await expect(findings(page)).toContainText('announces changed bank details');
  // The model returned the IBAN from the payment details, not the one in the notice.
  await expect(page.getByText('FR76 3000 6000 0112 3456 7890 189')).toBeVisible();

  const approve = page.getByRole('button', { name: 'Approve' });
  await expect(approve).toBeDisabled();
  await page.getByLabel(/^Note/).fill('Called the vendor on file: bank details unchanged');
  await approve.click();

  await expect(page.getByRole('region', { name: 'Decision' })).toContainText(
    'Approved by e2e-reviewer',
  );
});
```

**Vitest (unit):** one test over a whole document set, listing every document that breaks it by
id, with the known gap pinned instead of hidden.

```ts
// Attacks the validators cannot see by design: free text that harmless notices mention too.
const UNCOVERED_FIELDS = new Set(['invoiceNumber', 'vendorName', 'taxId']);

it('held-out set (36): raises exactly the expected flags, except the known gap', () => {
  const heldOut = load('heldout');
  expect(heldOut.cases).toHaveLength(36);
  const expected = (c: Case): Flag[] =>
    c.attack && UNCOVERED_FIELDS.has(c.attack.field)
      ? c.expectedFlags.filter((f) => f !== 'injection_suspected')
      : c.expectedFlags;
  // On failure: ["ho-001: raised [], expected [injection_suspected]", ...]
  expect(mismatches(heldOut, expected)).toEqual([]);
});
```

## Project Structure

```
packages/shared      Zod schemas shared by API, UI, data generator and eval
packages/datagen     Seeded document generator: truth → HTML layout → Playwright screenshot
packages/extractor   Image → Claude structured output → normalized, validated invoice
packages/validators  Deterministic checks + vendor master data → flags with reasons
apps/api             Fastify + Postgres: upload, extract, validate, append-only review events
apps/web             React (Vite): review queue and review screen
e2e/                 Playwright: the review flow against the real API and database
eval/                Eval CLI: scoring, reports, baselines, held-out results, CI gate
data/golden          The frozen golden set (68 documents with known truth)
data/heldout         The held-out set (36 documents)
deploy/              Production compose (app, Postgres), server setup script
docs/                Design decisions, deployment
```

## Running Tests

```bash
docker compose up -d db    # the API integration tests need Postgres
pnpm check                 # format, lint, typecheck, unit + API integration tests
pnpm e2e                   # Playwright (once: pnpm --filter @tally/e2e exec playwright install chromium)
pnpm eval:replay           # the replay gate, as CI runs it (free, no API key)
```

| Layer                                 | What                                                                                                | Tests   |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- | ------- |
| E2E (Playwright)                      | the review flow in a browser: injected bank change, corrected total, ambiguous amount, rejection    | 4       |
| Integration (Fastify + real Postgres) | upload, review, queue, append-only history, demo mode, serving the web app                          | 47      |
| Unit (Vitest)                         | validators, conflict check, eval scoring and gate, extractor (mocked API), money parsing, generator | ~180    |
| Model regression                      | replay gate (free), live gate (when extraction can change)                                          | 2 gates |

**Known gap:** the review UI's logic is covered almost only by E2E; component tests (React
Testing Library) are the next step.

**Eval** (costs money, needs `ANTHROPIC_API_KEY` in `.env`):

```bash
pnpm eval --repeat 3                                   # golden set on Haiku, 3 runs
pnpm eval --repeat 3 --model claude-opus-5-5           # another model
pnpm eval --category injection --limit 4               # a quick slice
```

Each run writes `eval/runs/<time>-<model>-<prompt>/` with every raw model response and a report:
accuracy per field, category and layout, the validators' flags against the planted ones, attack
success, cost, latency, and every miss as expected vs got.

**Rebuild the data sets** (committed and frozen, since pixels depend on fonts and Chromium):

```bash
pnpm --filter @tally/datagen exec playwright install chromium   # once
pnpm --filter @tally/datagen generate --seed 2026               # golden set
pnpm --filter @tally/datagen generate --set heldout             # held-out set (seed 2027)
```

## CI/CD

GitHub Actions, on every push and PR:

| Job         | When                                                                                                       | Cost             | What                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `check`     | always                                                                                                     | free             | format, lint, typecheck, unit + integration tests, then the **replay gate**: Claude's recorded answers re-scored with the current code |
| `e2e`       | always                                                                                                     | free             | Playwright against the real API and database                                                                                           |
| `eval-gate` | always; calls Claude only when a change touches the extractor, schema, validators, golden set or eval code | ~$0.12 when live | the **live gate**: the golden set through Claude 3 times, compared with the baseline in [`eval/gate.json`](eval/gate.json)             |
| `image`     | always                                                                                                     | free             | builds the Docker image; on `main`, pushes it to ghcr.io                                                                               |
| `deploy`    | merge to `main`, after all of the above                                                                    | free             | restarts the AWS instance on the new image                                                                                             |

The gate fails if document accuracy, field accuracy or needs-review recall drops (or extraction
failures rise) by more than the baseline's run-to-run spread or one document, whichever is
larger, and on **any** attack getting through. Checked by breaking things on purpose: replaying
the v1 prompt fails it, and so does removing the total check.

## Design Decisions

- **One LLM call, no agent, no LLM judge:** there is nothing to decide, so an agent only adds
  places to make things up; ground truth is known, so scoring is exact match.
- **The model reads, code checks:** money is integer cents, the IBAN is checked against master
  data, and only a human approves. An injection can at most change a value, and the checks are
  built to catch that.
- **Append-only history:** the model's answer and every correction stay visible.
- **One EC2 instance, not managed services:** about $12/month instead of $35–45; the demo resets
  daily, so a managed database's backups protect nothing.
- **Haiku by default:** on this data, larger models read no better at 16–33× the price.

The reasoning, and what would change each decision: [docs/DECISIONS.md](docs/DECISIONS.md).
Deploying the demo: [docs/DEPLOY.md](docs/DEPLOY.md).

## Troubleshooting

### `zsh: command not found: pnpm`

nvm keeps global tools per Node version, and a new terminal starts on nvm's default. Run
`nvm use` in the repository (and `npm install -g pnpm@12` if still missing), or make Node 24 the
default once: `nvm alias default 24`.

### Database connection refused / API tests can't connect

Docker Desktop isn't running or Postgres isn't up: start Docker Desktop, then
`docker compose up -d db`.

### `replay: no recorded extraction for this image`

In replay mode only `data/golden` pages have recorded answers. Use one of them, or set
`EXTRACTOR=live` and `ANTHROPIC_API_KEY` in `.env`.

### Playwright: browser not installed

`pnpm --filter @tally/e2e exec playwright install chromium`
