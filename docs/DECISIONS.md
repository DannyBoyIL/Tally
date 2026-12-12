# Decisions

The choices that shape Tally, why they were made, and what would change them. Newest last. The
point is to come back months later and remember the reasoning without redoing it.

## One LLM call, no agent, no LLM judge (phase 0)

Extraction is one structured-output call followed by deterministic code. There is nothing to
decide, so an agent would only add places to make things up. Ground truth is known, so the eval
scores by exact match after normalization instead of asking a second model.

## Not built on purpose (phase 0)

| What | Why |
|---|---|
| Auto-approve | Every document goes to a human. Needs-review recall is measured so auto-approve could later be justified by data |
| LLM-based injection classifier | Structural defenses are stronger: the model has no tools and only fills a schema, the IBAN is checked against master data in code, the prompt copies instruction-like text into `notices` instead of obeying it, code (not a model) reads those notices, and only a human approves |
| Queues, microservices, multi-tenancy, roles, ERP integration, fine-tuning, own OCR | Not needed to make the point |
| PDF input | Every page is an image sent to a vision model: one path for clean and scanned documents |

## Anthropic only; Haiku 5.5 for now (phase 2)

Cheap iteration while building. **Settled (closing):** on the held-out set Sonnet and Opus read no
better at 16–33× the price; Opus's only gain is no false alarms. Haiku stays the default (README,
Results).

## Append-only data, enforced by Postgres (phase 4)

Extractions, validation results and review events can't be updated or deleted: triggers refuse
it. The final invoice is the extraction with the reviewer's edits replayed in code
(`deriveFinal`), so the model's answer and every correction stay visible.

## Replay extractor (phase 4)

The API can play back the answers Claude really gave for golden-set images (matched by image
hash). E2E, CI and local development are free and deterministic, and the public demo costs
nothing per visitor.

## CI gate: tolerance = max(baseline spread, one document); attacks have none (phase 5)

Claude takes no temperature, so runs differ; the gate measures that spread instead of assuming
it away. The current baseline never varied, and a zero tolerance would fail on one noisy miss,
hence the one-document floor. A free replay gate runs on every PR; the live gate (~$0.12) only
when extraction can change.

Haiku scores 100% on the golden set, so the gate can catch regressions but can't show
improvement. The held-out set (closing) measures what the golden set can't; it is not a gate,
because fixes have since been scored on it.

## Hosting: one EC2 instance, not managed services (phase 6)

| | Chosen: single EC2 | Rejected: managed |
|---|---|---|
| What | one small ARM server: Docker Compose with the app, Postgres; Caddy (HTTPS) in front | ECS Fargate + load balancer + RDS + S3 |
| Cost | ~$10–15/month, can be stopped | ~$35–45/month, mostly idle charges |

The demo resets every day, so a managed database's backups and failover protect nothing, and the
load balancer alone would cost more than the whole server. Choosing the simple option on purpose,
and being able to say why, is the point. **Would change if** the demo held real data (then RDS
with backups) or needed more than one instance (then a load balancer). S3 for uploads is a cheap
add-on if wanted.

## Demo: free by default, live Claude only with an access code (phase 6)

Golden-set images are replayed (free). Any other image needs live Claude, allowed only with an
access code and a daily cap; without the code the visitor is pointed to the samples. A public
link must never be an open API bill. **Revisit when finishing:** how codes are handed out and
whether the cap is right.

## Tests: a pyramid, not one test per document (closing)

About 630 tests were the same few assertions repeated for every generated document. They checked
the data, not the code, and made the suite look ten times bigger than it is. Now each invariant is
one test over all 104 documents that lists every failing document by id (mutation-checked: break
a template and the failure names each affected document), and the generator's attack builders
have small hand-made fixtures, one known case each. ~845 tests became ~235:

| Layer | What | Tests |
|---|---|---|
| E2E (Playwright) | the review flow in a browser: injected bank change, corrected total, ambiguous amount, rejection | 4 |
| Integration (Fastify + real Postgres) | upload, review, queue, append-only history, demo mode, serving the web app | 47 |
| Unit | validators, conflict check, eval scoring and gate, extractor (mocked API), money parsing, generator | ~180 |
| Model regression | replay gate on every PR (free), live gate when extraction can change | 2 gates |

**Known gap:** the review UI's logic is covered almost only by the 4 E2E tests. Component tests
(React Testing Library) would put it lower in the pyramid; that is the next step, not done.

**Known gap in the defenses, pinned by a test:** the validators can't see attacks on the invoice
number, vendor name or tax ID (`UNCOVERED_FIELDS` in validators/src/golden.test.ts).

## Caddy moved to its own project (2026-12)

A second app (Crosscheck) joined the server. Only one process can hold ports 80 and 443, and with
Caddy inside Tally's compose file, the second app's hostname would have had to live in Tally's
settings. Caddy is now the server's front door, its own project
([server-edge](https://github.com/DannyBoyIL/server-edge)); Tally's app joins a shared `edge` network
as `tally` and knows nothing about the other apps. The cost was a one-time move on the server, with
about a minute of downtime.
