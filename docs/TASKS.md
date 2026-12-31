# HoneyJar task board

As of Dec 4, 2026 (ET)

This file is the source of truth for HoneyJar tracking and replaces the Grok Pages Master Task Board. Update only the rows that change, ideally in the same PR as the code. P0 next is HJ-013 (F4c test suite). P1/F2 work stays on hold.

## Summary

| Status | Count |
|---|---:|
| Backlog | 31 |
| In Progress (Dev) | 1 |
| Testing (QA) | 7 |
| Docs | 0 |
| Deployment (DevOps) | 0 |
| Done | 23 |
| Blocked | 2 |
| **Total** | **64** |

On hold: 9 (7 Testing, 2 Blocked).

## Tickets

| ID | Phase | Feature | Title | Owner | Status | Depends on | PR |
|---|---|---|---|---|---|---|---|
| HJ-049 | P0 | Shared (§4 test baseline) | `npm test` fails on main | - | Done | — | [#16](https://github.com/davisjw/HoneyJar/pull/16) |
| HJ-001 | P0 | F4a (§4.1 production mode) | Add `isProductionMode()` helper driven by `HONEYJAR_ENV` | - | Done | — | [#7](https://github.com/davisjw/HoneyJar/pull/7) |
| HJ-002 | P0 | Secret box (§3, shared; used by F4a + F4c) | Build the secret box: versioned envelope with HKDF per-purpose keys and key rotation | - | Done | — | [#7](https://github.com/davisjw/HoneyJar/pull/7) |
| HJ-003 | P0 | F4a | Fail fast on a missing, short or dev-default `BETTER_AUTH_SECRET` in production mode | - | Done | HJ-001 | [#13](https://github.com/davisjw/HoneyJar/pull/13) |
| HJ-004 | P0 | F4a (§4.1 production mode) | Not-in-production-mode safety net: startup warning, Customize banner, read-only mode display | - | Done | HJ-001 | [#14](https://github.com/davisjw/HoneyJar/pull/14) |
| HJ-005 | P0 | F4a | HJF1 receipt file format with legacy read fallback | - | Done | HJ-002 | [#14](https://github.com/davisjw/HoneyJar/pull/14) |
| HJ-006 | P0 | F4a | `npm run files:rekey` migration command | - | Done | HJ-005 | [#15](https://github.com/davisjw/HoneyJar/pull/15) |
| HJ-007 | P0 | F4a | `compose.yaml` defaults to production mode with no built-in dev secret | - | Done | HJ-003 | [#13](https://github.com/davisjw/HoneyJar/pull/13) |
| HJ-008 | P0 | F4a | F4a test suite: file format, rekey, production-mode guard matrix | - | Done | HJ-003, HJ-004, HJ-005, HJ-006 | [#37](https://github.com/davisjw/HoneyJar/pull/37) |
| HJ-009 | P0 | F4a | QA: review and verify F4a | - | Done | HJ-001, HJ-003, HJ-004, HJ-005, HJ-006, HJ-007, HJ-008, HJ-019 | [#37](https://github.com/davisjw/HoneyJar/pull/37) |
| HJ-010 | P0 | F4c | Encrypt `profiles.openai_key` on write in `profile.update` | - | Done | HJ-002 | [#15](https://github.com/davisjw/HoneyJar/pull/15) |
| HJ-011 | P0 | F4c | Decrypt the OpenAI key just before the advisor call; handle legacy and failure | - | Done | HJ-002 | [#15](https://github.com/davisjw/HoneyJar/pull/15) |
| HJ-012 | P0 | F4c | `npm run secrets:migrate` and production-mode startup migration | - | Done | HJ-001, HJ-002, HJ-010 | [#17](https://github.com/davisjw/HoneyJar/pull/17) |
| HJ-013 | P0 | F4c | F4c test suite: secret-box migration, carry-through, rotation, Bearer mock | Lead Developer | In Progress (Dev) | HJ-010, HJ-011, HJ-012 | [#40](https://github.com/davisjw/HoneyJar/pull/40) |
| HJ-014 | P0 | F4c | QA: review and verify F4c | - | Backlog | HJ-010, HJ-011, HJ-012, HJ-013 | - |
| HJ-015 | P0 | F5a | Correct `docs/features.md` mismatches | - | Done | — | [#6](https://github.com/davisjw/HoneyJar/pull/6) |
| HJ-016 | P0 | F5a | Correct `docs/plan.md` and write the approved plan amendment | - | Done | — | [#6](https://github.com/davisjw/HoneyJar/pull/6) |
| HJ-017 | P0 | F5a | Correct Ollama docs: the server calls Ollama, not the browser | - | Done | — | [#6](https://github.com/davisjw/HoneyJar/pull/6) |
| HJ-041 | P0 | F5a | Correct remaining "CSV import" mentions in `docs/architecture.md` | - | Done | — | [#6](https://github.com/davisjw/HoneyJar/pull/6) |
| HJ-018 | P0 | F5a | `docs/install.md`: production mode, secret rules, secret migration | - | Backlog | HJ-003, HJ-006, HJ-007, HJ-012 | - |
| HJ-019 | P0 | F4a + F4c (deployment) | Upgrade note for existing Docker installs and release note for the secret requirement and key migrations | - | Done | HJ-003, HJ-006, HJ-007, HJ-012 | [#13](https://github.com/davisjw/HoneyJar/pull/13) |
| HJ-020 | P0 | F5a | QA: verify all F5a doc corrections against cited code | - | Backlog | HJ-015, HJ-016, HJ-017, HJ-018, HJ-041 | - |
| HJ-050 | P0 | F5b | Docs refresh at end of P0 | - | Backlog | HJ-049, HJ-001, HJ-002, HJ-003, HJ-004, HJ-005, HJ-006, HJ-007, HJ-008, HJ-009, HJ-010, HJ-011, HJ-012, HJ-013, HJ-014, HJ-015, HJ-016, HJ-017, HJ-041, HJ-018, HJ-019, HJ-020 | - |
| HJ-042 | P1 | F2 | Statement-parser adapter interface and registry | Lead Developer | Blocked · on hold | — | [#11](https://github.com/davisjw/HoneyJar/pull/11) |
| HJ-021 | P1 | F2 (shared with F1) | Migration `0025_external_ids.sql`: external id columns + partial unique index | Lead Reviewer | Testing (QA) · on hold | — | [#10](https://github.com/davisjw/HoneyJar/pull/10) |
| HJ-022 | P1 | F2 | OFX/QFX statement-parser adapter: extract FITID into `externalId` | Lead Reviewer | Testing (QA) · on hold | — | [#10](https://github.com/davisjw/HoneyJar/pull/10) |
| HJ-023 | P1 | F2 | QIF statement-parser adapter (`parseQif`) | Lead Developer | Blocked · on hold | — | [#12](https://github.com/davisjw/HoneyJar/pull/12) |
| HJ-024 | P1 | F2 | Types and data mapping for `externalSource` / `externalId` | - | Backlog | HJ-021, HJ-042 | - |
| HJ-025 | P1 | F2 | Registry dispatch in `parseStatement`; accept list and labels from adapters | - | Backlog | HJ-042, HJ-023 | - |
| HJ-026 | P1 | F2 | `txn.import` persists external ids and skips unique-index conflicts | - | Backlog | HJ-021, HJ-024, HJ-042 | - |
| HJ-027 | P1 | F2 | Exact bank-ID dedupe before fuzzy matching in import review | - | Backlog | HJ-021, HJ-022, HJ-024, HJ-042 | - |
| HJ-028 | P1 | F2 | F2 test suite: parser cases, fuzz, integration, UI smoke | - | Backlog | HJ-022, HJ-023, HJ-025, HJ-026, HJ-027, HJ-042 | - |
| HJ-029 | P1 | F2 | QA: review and verify F2 | - | Backlog | HJ-021, HJ-022, HJ-023, HJ-024, HJ-025, HJ-026, HJ-027, HJ-028, HJ-042 | - |
| HJ-048 | P1 | F3a | Storage-agnostic filter spec and `TransactionStore` adapter interface | - | Done | — | [#9](https://github.com/davisjw/HoneyJar/pull/9) |
| HJ-030 | P1 | F3a | Migration: transactions index `(user_id, posted_on desc, id desc)` | - | Done | — | [#9](https://github.com/davisjw/HoneyJar/pull/9) |
| HJ-031 | P1 | F3a | Investigate `packTags` and define the tag filter predicate | - | Done | — | [#9](https://github.com/davisjw/HoneyJar/pull/9) |
| HJ-032 | P1 | F3a | Opaque cursor codec with filter hash | - | Done | — | [#9](https://github.com/davisjw/HoneyJar/pull/9) |
| HJ-033 | P1 | F3a | MCP: JSON Schema `inputSchema` for every existing tool | - | Done | — | [#9](https://github.com/davisjw/HoneyJar/pull/9) |
| HJ-034 | P1 | F3a | SQL `TransactionStore` adapter (Postgres + PGLite): keyset paging and filters | - | Backlog | HJ-030, HJ-031, HJ-032, HJ-048 | - |
| HJ-035 | P1 | F3a | Wire `GET /transactions` and `GET /jars?id=` to paging and filters | - | Backlog | HJ-034, HJ-048 | - |
| HJ-036 | P1 | F3a | MCP: declare new parameters, forward all declared keys, return `nextCursor` | - | Backlog | HJ-033, HJ-035, HJ-048 | - |
| HJ-037 | P1 | F3a | F3a test suite: cursor, integration parity, regression, MCP contract | - | Backlog | HJ-032, HJ-035, HJ-036, HJ-048 | - |
| HJ-038 | P1 | F3a | 100k-row benchmark for `/transactions?limit=200` | - | Backlog | HJ-035 | - |
| HJ-039 | P1 | F3a | Update `docs/api.md` for paging, filters and MCP schemas | - | Backlog | HJ-035, HJ-036 | - |
| HJ-040 | P1 | F3a | QA: review and verify F3a | - | Backlog | HJ-030, HJ-031, HJ-032, HJ-033, HJ-034, HJ-035, HJ-036, HJ-037, HJ-038, HJ-039, HJ-048 | - |
| HJ-043 | P1 | F5b | Write `docs/connectors.md` (F5 FR2) | Lead Reviewer | Testing (QA) · on hold | — | [#8](https://github.com/davisjw/HoneyJar/pull/8) |
| HJ-044 | P1 | F5b | Add the "docs updated in this PR" checklist item (F5 FR3) | Lead Reviewer | Testing (QA) · on hold | — | [#8](https://github.com/davisjw/HoneyJar/pull/8) |
| HJ-045 | P1 | F5b | Doc-drift check script (F5 FR4) | Lead Reviewer | Testing (QA) · on hold | — | [#8](https://github.com/davisjw/HoneyJar/pull/8) |
| HJ-046 | P1 | F5b | Relative-link checker over `docs/*.md` | Lead Reviewer | Testing (QA) · on hold | — | [#8](https://github.com/davisjw/HoneyJar/pull/8) |
| HJ-047 | P1 | F5b | QA: review and verify F5b | Lead Reviewer | Testing (QA) · on hold | HJ-043, HJ-044, HJ-045, HJ-046 | [#8](https://github.com/davisjw/HoneyJar/pull/8) |
| HJ-051 | P1 | F5b | Docs refresh at end of P1 | - | Backlog | HJ-042, HJ-021, HJ-022, HJ-023, HJ-024, HJ-025, HJ-026, HJ-027, HJ-028, HJ-029, HJ-048, HJ-030, HJ-031, HJ-032, HJ-033, HJ-034, HJ-035, HJ-036, HJ-037, HJ-038, HJ-039, HJ-040, HJ-043, HJ-044, HJ-045, HJ-046, HJ-047 | - |
| HJ-052 | P2 | F5b | Docs accuracy nits (architecture.md, api.md) | - | Backlog | — | - |
| HJ-053 | After P4 | F10.1 | F10.1: AI provider interface, search-capable adapter, cost caps and disclosures | - | Backlog | Completion of P0–P4, HJ-002 | - |
| HJ-054 | After P4 | F9.1 | F9.1: Shopping lists, built-in web search prices, household prices and transaction links | - | Backlog | HJ-053 | - |
| HJ-055 | After P4 | F10.2 | F10.2: Claude, Gemini and OpenWebUI adapters with encrypted keys | - | Backlog | HJ-053, HJ-054, HJ-002 | - |
| HJ-056 | After P4 | F10.3 | F10.3: MCP compatibility, conformance fixes and per-service client tests | - | Backlog | HJ-053, HJ-055 | - |
| HJ-057 | After P4 | F9.2 | F9.2: Optional SearXNG and Brave search adapters | - | Backlog | HJ-053, HJ-054 | - |
| HJ-058 | After P4 | F9.3 | F9.3: Retailer adapters, read-only MCP list tools and scheduled price refresh | - | Backlog | HJ-054, P2 job runner (PRD §3.1) | - |
| HJ-059 | After P4 | F10 | F10 test suite: provider contracts, secrets, caps, MCP conformance and egress | - | Backlog | HJ-053, HJ-055, HJ-056 | - |
| HJ-060 | After P4 | F9 | F9 test suite: cadence, pricing, provenance, links, safety and egress | - | Backlog | HJ-054, HJ-057, HJ-058 | - |
| HJ-061 | After P4 | F10 | F10 docs: connectors, adapters and MCP compatibility | - | Backlog | HJ-053, HJ-055, HJ-056 | - |
| HJ-062 | After P4 | F9 | F9 docs: shopping lists and price sources | - | Backlog | HJ-054, HJ-057, HJ-058 | - |
| HJ-063 | After P4 | F10 | QA: review and verify F10 | - | Backlog | HJ-053, HJ-055, HJ-056, HJ-059, HJ-061 | - |
| HJ-064 | After P4 | F9 | QA: review and verify F9 | - | Backlog | HJ-054, HJ-057, HJ-058, HJ-060, HJ-062 | - |

## Approved features — Approved Dec 31, 2026 (Jeremy)

F9 and F10 are approved backlog items. Jeremy decided to build both features after all currently planned work, after P4, and to start shopping with provider built-in web search plus household-entered prices. D2, D3, D5, D6 and D7 are approved decisions. Sequence: F10.1 → F9.1 → F9.2; F9.3 scheduled refresh needs the P2 job runner. F10 later continues with F10.2 and F10.3. Nothing here is ready to start. Details: [PRD F9](PRD.md#f9) and [PRD F10](PRD.md#f10).

| Feature | Title | Status | Tickets |
|---|---|---|---|
| F9 | Shopping list with price comparison and transaction links | Backlog · Approved Dec 31, 2026 (Jeremy) | HJ-054, HJ-057, HJ-058, HJ-060, HJ-062, HJ-064 |
| F10 | Native AI service integrations (Claude, Gemini, OpenWebUI added) and MCP compatibility | Backlog · Approved Dec 31, 2026 (Jeremy) | HJ-053, HJ-055, HJ-056, HJ-059, HJ-061, HJ-063 |

## Awaiting Jeremy's merge approval

None pending as of Dec 4, 2026 (ET).

## What's next

- P0 next is HJ-013 (F4c test suite). Then the remaining P0 backlog, in ledger order: HJ-014 (F4c QA), HJ-018 (`docs/install.md`), HJ-020 (F5a QA), HJ-050 (P0 docs refresh). Finish P0 before any new P1 work, with about 3 tickets in dev at most.
- P1/F2 work stays on hold: [PR #8](https://github.com/davisjw/HoneyJar/pull/8) (HJ-043–047), [PR #10](https://github.com/davisjw/HoneyJar/pull/10) (HJ-021, HJ-022), [PR #11](https://github.com/davisjw/HoneyJar/pull/11) (HJ-042), [PR #12](https://github.com/davisjw/HoneyJar/pull/12) (HJ-023).
- The phase docs-refresh tickets are HJ-050 (end of P0) and HJ-051 (end of P1).
- P2 nit (non-blocking, logged Nov 20 with HJ-008): assert the non-production warnings in `production-secret.test.ts:387-406`.

## Ticket details

### P0

**HJ-049 — `npm test` fails on main.** `npm test` exits 0 on a clean `main` (scripts 196/196, app 135/135, `household-load` passes). The migration-plan list is derived from `migrations/*.sql`, which covers the `0025` AC. Merged in [#16](https://github.com/davisjw/HoneyJar/pull/16) on Nov 13 (merge `11595302`).

**HJ-001 — `isProductionMode()`.** `HONEYJAR_ENV=production` is the only switch that turns production mode on (any host); unset/`development`/`preview` are false; `NODE_ENV`, Vite mode, and `GROK_PROJECT_ID` alone do not change the result. An unrecognised value throws `HoneyJarEnvError`. Merged in [#7](https://github.com/davisjw/HoneyJar/pull/7) on Nov 13 (main `5ba3440a`).

**HJ-002 — Secret box.** Versioned envelope with HKDF per-purpose keys and rotation (`HONEYJAR_OLD_SECRETS`); purpose separation (`openai-key` vs `files`). Implementation: salt `honeyjar-secret-box-v1`, purpose in HKDF info and AEAD AAD, `kid` is the first 16 hex chars of a SHA-256. Same PR and merge as HJ-001 ([#7](https://github.com/davisjw/HoneyJar/pull/7)).

**HJ-003 — Production secret hard-stop.** In production, a missing, short, or dev-default `BETTER_AUTH_SECRET` fails startup with an actionable error (names the variable, the 32-byte rule, how to generate a value, and `docs/install.md`). Node exits 1; serverless returns 500 and serves no request with a fallback. Development still starts, with a warning. Merged in [#13](https://github.com/davisjw/HoneyJar/pull/13) on Nov 13 (main `5ba3440a`).

**HJ-004 — Not-in-production-mode safety net.** Exact banner text: "This instance is not in production mode. Set HONEYJAR_ENV=production." Owners only, and only when `HONEYJAR_ENV` is unset and the instance looks deployed (local = `localhost`, `*.localhost`, `127.0.0.1`, `::1`, or `0.0.0.0`; unparseable auth URL counts as non-local). Customize shows the mode read-only. Merged in [#14](https://github.com/davisjw/HoneyJar/pull/14) on Nov 20 (`4e134c3f`).

**HJ-005 — HJF1 receipts.** HJF1 layout is magic + kid hint + iv + tag + ciphertext; legacy files try the current secret and then the dev default, never old secrets. A GCM-auth failure returns a typed error and does not crash; export zip still contains decrypted receipts. Same PR and merge as HJ-004 ([#14](https://github.com/davisjw/HoneyJar/pull/14)).

**HJ-006 — `files:rekey`.** Rekeys 100 legacy receipts to HJF1 under a new secret, byte-identical; idempotent, resumable via temp-file + rename, supports `--dry-run`, exits non-zero on failure; logs counts only, no file names. Merged in [#15](https://github.com/davisjw/HoneyJar/pull/15) on Nov 20 (`d3a8feb8`).

**HJ-007 — Compose production default.** `compose.yaml` has no built-in dev secret and defaults `HONEYJAR_ENV` to `production`. `docker compose up` without `BETTER_AUTH_SECRET` hard-stops with the HJ-003 message. Same PR and merge as HJ-003 ([#13](https://github.com/davisjw/HoneyJar/pull/13)).

**HJ-008 — F4a test suite.** F4a file-format, rekey, and production-mode guard matrix; new tests listed in `package.json` `test`. Merged in [#37](https://github.com/davisjw/HoneyJar/pull/37) on Nov 20, 2026, 2:36 PM ET by davisjw (merge `7a8e1387`, head `340864f4`). Docker AC1 gap accepted: no Docker was available, so AC1 was not verified on the Docker image; the production build was verified. P2 nit: assert the non-production warnings in `production-secret.test.ts:387-406`.

**HJ-009 — F4a QA.** F4a AC1–AC3 and the compose hard-stop / upgrade note, verified via the [#37](https://github.com/davisjw/HoneyJar/pull/37) review on Nov 20. Note: `docker compose up` has not been run (dev VM has no Docker), which is the accepted HJ-008 Docker AC1 gap. No `- **PR:**` field in the ledger.

**HJ-010 — Encrypt OpenAI key on write.** `profile.update` stores a new key only as an `hjs1:` envelope, after trim and a 300-char cap; saving any other profile field leaves the stored envelope byte-identical. Merged in [#15](https://github.com/davisjw/HoneyJar/pull/15) on Nov 20.

**HJ-011 — Decrypt just in time.** The advisor decrypts immediately before the Bearer call; legacy plaintext passes through; decrypt failure shows "Re-enter your OpenAI key in Customize" and sends nothing; the key never appears in logs. Same PR and merge as HJ-010 ([#15](https://github.com/davisjw/HoneyJar/pull/15)).

**HJ-012 — `secrets:migrate`.** Idempotent encryption of legacy `openai_key` values (and re-wrap on rotation); also runs at startup in production mode. After migration, `select openai_key from profiles` shows only `hjs1:` envelopes. Merged in [#17](https://github.com/davisjw/HoneyJar/pull/17) on Nov 21, 2026, 10:50 PM ET by davisjw (merge `5e91ce94`, head `4bc8ba98`).

**HJ-013 — F4c test suite.** Automated coverage of AC4/AC5, migration, carry-through, rotation, and a mock OpenAI Bearer assertion; tests listed in `package.json` `test`. Backlog; unblocked now that HJ-012 is merged.

**HJ-014 — F4c QA.** Confirm AC4/AC5 and that the key never appears in logs or client payloads. Depends on HJ-013.

**HJ-015 / HJ-016 / HJ-017 / HJ-041 — F5a doc corrections.** Features, plan amendment (SimpleFIN and the quote feed moved out of "Explicitly not in version 2"), Ollama (server, not browser), and remaining "CSV import" wording in `docs/architecture.md`. Docs-only; merged together in [#6](https://github.com/davisjw/HoneyJar/pull/6) (`a625e70f`).

**HJ-018 — `docs/install.md`.** Document `HONEYJAR_ENV`, the F4a secret rule, and `secrets:migrate`, with Docker and serverless examples. Job-runner variables are deferred to P2. Backlog; depends on HJ-012.

**HJ-019 — Docker upgrade note.** Ships in `docs/upgrade.md` with [#13](https://github.com/davisjw/HoneyJar/pull/13) (merged Nov 13). AC amended (PM authority, Nov 13): ordered steps are (1) set `HONEYJAR_ENV=production` and a real `BETTER_AUTH_SECRET`, (2) back up the `honeyjar-files` volume and the database, (3) run the re-encryption commands from HJ-006 (`files:rekey`, #15) and HJ-012 (`secrets:migrate`, #17). The note states that compose intentionally stops without a secret.

**HJ-020 — F5a QA.** Re-verify every corrected claim against a cited `path:line` (AC1, AC3 without job-runner variables, AC4). Depends on HJ-018 and the already-merged F5a doc tickets.

**HJ-050 — P0 docs refresh.** End-of-phase refresh so every doc touched by P0 matches the merged code (production mode, secret rules, secret box, OpenAI key encryption, rekey/migrate, F5a corrections, `docs/upgrade.md`). Depends on all P0 tickets.

### P1

**HJ-042 — Statement-parser adapter interface.** Registry so a new format is a registered adapter only; CSV is a frozen, built-in, always-last adapter with a catch-all `detect`, no `parser ?? csvStatementParser` fallback, and tests that it is present, last, and can't be removed. `contract.ts` re-export must be test-only. QA failed on [#11](https://github.com/davisjw/HoneyJar/pull/11); back with Lead Developer. Blocked and on hold. Stacked merge order: #11 → #10 → #12.

**HJ-021 — Migration `0025_external_ids.sql`.** Additive `external_source` / `external_id` columns (default `''`) and a partial unique index that ignores blank ids. The `0025` index is not built `CONCURRENTLY` (migrations run in a transaction; PGLite doesn't support it). QA passed on PGLite; Postgres run (`HONEYJAR_TEST_DATABASE_URL`) and the #11 merge are still pending. [#10](https://github.com/davisjw/HoneyJar/pull/10), on hold.

**HJ-022 — OFX/QFX adapter.** Extract FITID into `externalId` (trimmed, capped at 255). OFX with/without FITID and in-file duplicates covered; existing OFX cases still pass. Same PR and hold as HJ-021 ([#10](https://github.com/davisjw/HoneyJar/pull/10)).

**HJ-023 — QIF adapter.** Q9 defaults: per-file date-order detection (M/D when every date is ambiguous; reject a self-contradicting file), `/Class` → tag, `[Account]` → transfer, no category auto-create, splits as one parent row with a warning. QIF is gated out of the paste path until HJ-025. QA failed on [#12](https://github.com/davisjw/HoneyJar/pull/12); back with Lead Developer. Blocked and on hold.

**HJ-024 — External id types.** `Txn` objects from the workspace and the API include `externalSource` / `externalId`; API/MCP cannot write them. Backlog (held for P0).

**HJ-025 — Registry dispatch.** Accept list and labels come from the registry; a non-OFX/non-QIF file still parses as CSV; `.qif` upload reaches review; QIF paste and upload are enabled only together. Pasted QIF already parses via HJ-023; this ticket keeps the file picker and label. Backlog (held for P0).

**HJ-026 — Persist external ids.** `txn.import` persists ids and reports unique-index conflicts as skips; CSV stays `external_id = ''` with fuzzy dedupe only. Backlog (held for P0).

**HJ-027 — Exact bank-ID dedupe.** Same OFX twice → 100% already imported, 0 new rows; overlapping files import only the new rows; empty FITID falls back to fuzzy matching; no `'ofx'` literal in the dedupe path. Backlog (held for P0).

**HJ-028 — F2 test suite.** AC1–AC5, PGLite and Postgres, and at least one fixture per approved QIF default (Q9). Backlog (held for P0).

**HJ-029 — F2 QA.** AC1–AC5, adapter contract, and the approved QIF defaults. Backlog (held for P0).

**HJ-048 — Filter spec / `TransactionStore`.** Storage-agnostic filter spec and adapter interface; HTTP and MCP share the same normalizer (`limit` 1–200, default 50; repeatable `tag` with AND). Merged in [#9](https://github.com/davisjw/HoneyJar/pull/9) on Oct 31 (`fd5f087e`).

**HJ-030 — Keyset index.** Additive transactions index `(user_id, posted_on desc, id desc)` as `0027_txn_keyset.sql` (`0026` stays reserved for F1). Postgres index-test AC met (PG 16.15). Same PR and merge as HJ-048 ([#9](https://github.com/davisjw/HoneyJar/pull/9)).

**HJ-031 — Tag filter predicate.** `packTags` is filtered with a case-insensitive, AND-ed residual predicate, not an index; no `transaction_tags` table. Same PR and merge ([#9](https://github.com/davisjw/HoneyJar/pull/9)).

**HJ-032 — Opaque cursor codec.** Filter hash is SHA-256; a bad cursor returns 400 `cursor_mismatch`; codec has no DB imports. Same PR and merge ([#9](https://github.com/davisjw/HoneyJar/pull/9)).

**HJ-033 — MCP `inputSchema`.** `tools/list` returns a JSON Schema 2020-12 `inputSchema` for every existing tool. Same PR and merge ([#9](https://github.com/davisjw/HoneyJar/pull/9)). Once HJ-033/HJ-036 and HJ-034/HJ-035 land, update the doc-drift test (HJ-045) and `docs/api.md` (HJ-039) in the same change.

**HJ-034 — SQL store adapter.** Keyset paging and filters on Postgres and PGLite; no `loadWorkspace` on `/transactions`; guard the `::jsonb` tags cast against legacy `''` or comma-separated strings; `COLLATE "C"` on the `id` tie-break. Backlog (held for P0).

**HJ-035 — Wire HTTP paging.** 1,234-row fixture with `limit=200` yields 1,234 unique ids across 7 pages; existing `from`/`to`/`limit` callers get the same page-1 results; mismatched cursor → 400. Backlog (held for P0).

**HJ-036 — MCP paging parameters.** `list_transactions` accepts `personId` and `cursor`; undeclared keys are not forwarded. Backlog (held for P0).

**HJ-037 — F3a test suite.** AC1, AC2, AC4, AC8 automated on both databases. Backlog (held for P0).

**HJ-038 — 100k-row benchmark.** p95 < 300 ms with 100k rows on Postgres for `/transactions?limit=200`; script runnable and documented. Backlog (held for P0).

**HJ-039 — `docs/api.md`.** Parameters, responses, rate-limit and CORS notes match the shipped API and MCP schemas. Backlog (held for P0).

**HJ-040 — F3a QA.** AC1–AC4 and AC8; filter layer and cursor codec stay storage-agnostic. Backlog (held for P0).

**HJ-043 — `docs/connectors.md`.** Every outbound integration listed with host, data sent, and how to disable it, including the DuckDuckGo contact lookup; linked from `docs/install.md`. In [#8](https://github.com/davisjw/HoneyJar/pull/8) at `d3e1e6c7` (re-review after a QA failure at `6060d561`). On hold.

**HJ-044 — Docs checklist item.** New PRs show a "docs updated in this PR" item naming `docs/api.md`, `docs/install.md`, and `docs/connectors.md`. Same PR and hold ([#8](https://github.com/davisjw/HoneyJar/pull/8)).

**HJ-045 — Doc-drift check.** Fails in `npm test` when an HTTP METHOD/path pair or MCP tool is added without docs; `POST /transactions` is documented. Same PR and hold ([#8](https://github.com/davisjw/HoneyJar/pull/8)).

**HJ-046 — Relative-link checker.** Fails on a broken relative link in `docs/*.md`; runs in `npm test`. Same PR and hold ([#8](https://github.com/davisjw/HoneyJar/pull/8)).

**HJ-047 — F5b QA.** F5 AC2 (including the negative case), `docs/connectors.md` matches the code, and the link checker passes. Same PR and hold ([#8](https://github.com/davisjw/HoneyJar/pull/8)).

**HJ-051 — P1 docs refresh.** End-of-phase refresh so `docs/features.md`, `docs/api.md`, `docs/install.md`, and `docs/connectors.md` match the merged P1 code; doc-drift and link checks pass. The ledger section has no Note field.

### P2

**HJ-052 — Docs accuracy nits.** Targeted wording fixes in `docs/architecture.md` and `docs/api.md`. Bundled with the P2 job-runner docs pass; P2 is not in the cleared scope.

### After P4 — F10 and F9

Source: [PRD F10](PRD.md#f10) and [PRD F9](PRD.md#f9) (v1.3). The PRD numbers F9 and F10 requirements and acceptance criteria separately; only F9-R5 is given an inline ID in the PRD. Every ticket here is queued behind P4.

**F10 deployment / infrastructure note** ([F10](PRD.md#f10) Deployment / infrastructure needs).

- Additive migration for profile and usage columns.
- Egress to `api.anthropic.com` and `generativelanguage.googleapis.com` plus existing provider hosts.
- MCP clients hosted by vendors need HoneyJar reachable over public HTTPS (Claude: port 443).
- Docs updates in `docs/connectors.md` and `docs/api.md` (HJ-061).
- F10.1 keeps the server-wide `XAI_API_KEY` for Grok (D5).

**F9 deployment / infrastructure note** ([F9](PRD.md#f9) Deployment / infrastructure needs).

- Additive migrations (next free number at implementation; `0026` stays reserved for F1).
- F9.1 needs egress to the selected AI provider and safe fetches of cited source pages.
- Later optional: self-hosted SearXNG with JSON enabled, or a Brave key sealed in the secret box.
- Egress only to chosen hosts.
- `docs/connectors.md` section per external source when shipped (HJ-062).
- F9.3 scheduled refresh needs the P2 job runner (PRD §3.1).

**HJ-053 — F10.1: AI provider interface, search-capable adapter, cost caps and disclosures.**

- **Feature:** F10.1
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** Completion of P0–P4, HJ-002
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Build the first [F10](PRD.md#f10) slice: an `AiProvider` interface and registry (§1.2 item 6) wrapping the existing Grok, OpenAI and Ollama providers, with a separate shopping provider setting, built-in web search for at least one adapter (existing Grok or OpenAI provider), and the cost caps and disclosures needed by search. F10 requirement 4's new per-household encrypted provider keys belong to F10.2; F10.1 keeps the existing encrypted OpenAI key (HJ-010, HJ-011).

**Acceptance criteria**

- [ ] The registry defines capability flags for tools, structured output and web search; a search-capable adapter returns candidate prices with source URLs and usage (F10 requirement 1). A stub provider serves the advisor end to end without core changes (F10 AC1).
- [ ] Grok, OpenAI and Ollama advisor requests match pre-change behavior (F10 requirement 2, AC2). Ollama keeps `/api/chat`; local URLs are allowed by an explicit operator setting (F10 requirement 5).
- [ ] Advisor and shopping providers can be set independently (F10 requirement 3, AC5).
- [ ] Grok keeps the server-wide `XAI_API_KEY`; the operator's xAI account is billed for these Grok searches (F10 requirement 4, D5).
- [ ] Per-household daily request caps and optional monthly caps are stored in the database. Every shopping web search and retry counts toward them; search calls and estimated search fees are recorded (F10 requirement 8). A request over the daily cap is refused before any outbound call (F10 AC9).
- [ ] Customize shows what each provider receives before it is enabled (F10 requirement 9, AC11).
- [ ] Providers without structured output use prompt-and-validate; invalid output is rejected and not stored (F10 requirement 6, AC10). Timeout, auth, rate-limit and invalid-output failures show specific messages, with no silent provider switch (F10 requirement 7, AC8).

**Open questions**

- The PRD does not specify default values for the daily request caps or the optional monthly caps (F10 requirement 8). Which defaults should apply?

**HJ-054 — F9.1: Shopping lists, built-in web search prices, household prices and transaction links.**

- **Feature:** F9.1
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-053
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Build the first [F9](PRD.md#f9) slice: shopping lists, recurring items added on open, opt-in price lookup through the selected shopping provider's built-in web search via F10, URL safety, provenance labels, manual and household-recorded prices, and transaction links (D1, D2).

**Acceptance criteria**

- [ ] Lists and items store name, quantity, unit, note, preferred store, category and status; items can be created, edited, checked off and deleted (F9 requirement 1, AC2).
- [ ] Recurring items have a cadence, next due date and optional reference to an existing bill. Due items are added when the list is opened, without a background job; a biweekly item due Dec 30 shows as due with next due Jan 13. Shopping items are never bills and linking one to a bill changes neither the bill nor cash-flow projections (F9 requirements 2–3, AC3–AC4).
- [ ] A price check calls the selected shopping provider's built-in web search through the F10 interface, with no SearXNG or Brave configuration. OpenAI uses its current web search tool, not the earlier preview tool. Price sources are pluggable adapters; a stub adapter works end to end without core changes. Google Custom Search and Bing Search APIs are not offered (F9 requirement 7, F9 search fees, AC16, AC18).
- [ ] Each price observation stores source type (`retailer_api`, `web_result`, `receipt`, `transaction`, `manual`), source URL, checked-at time, store and location, price, pack size and unit, unit price, shipping, tax status and membership requirement. Every displayed price shows these; missing values show "unknown" (F9 requirement 4, AC5).
- [ ] F9-R5: an AI output is never stored or shown as a found price. AI may normalize names, match products or extract a price from a fetched page; extracted prices keep the page URL and are labeled "read from page by AI, unverified" until confirmed. The URL comes from the provider's search results or citations, HoneyJar fetches it through the URL safety check to verify the price, and records that fetch's time. A price without a fetched source URL or checked-at time, or an AI-guessed price, is discarded (F9 requirement 5, AC6–AC7).
- [ ] Stores with no reliable source use household-recorded prices (D2). If the selected provider has no built-in web search (for example local Ollama), search is shown as unavailable, household-recorded prices remain, and HoneyJar does not switch providers silently (F9 requirement 7).
- [ ] Best-price ranking compares the same unit basis, includes shipping, flags unknown tax or membership cost, and marks observations older than the stale age (default 7 days) as stale. Ranking excludes stale or non-comparable observations (F9 requirement 6, AC8). Kroger prices are shown for Kroger only and excluded from cross-retailer ranking (F9 requirement 8, D3).
- [ ] Transaction links join one item purchase to one transaction with an allocated amount, supporting partial purchases, several items on one transaction, one item across transactions, and refunds that reduce net paid. Allocations exceeding the transaction amount are rejected. Links never create, edit or duplicate transactions, and spending reports are identical before and after any link or unlink. Link suggestions are saved only after a person confirms (F9 requirements 9–10, AC9–AC12).
- [ ] Shopping is opt-in and off by default; external price lookup is a separate switch. When disabled there is no Shopping nav item and zero requests to price or search hosts. Search queries contain only item text and an optional ZIP or store name, never financial data (F9 requirement 11, AC1, AC13).
- [ ] Every fetched URL is checked: http/https only; private, loopback, link-local and metadata addresses are rejected after DNS resolution; redirects are re-checked; size and time limits apply. Refused URLs receive no request. Web and model output is untrusted and rendered as text. The existing contact lookup is not reused (F9 requirement 12, AC14–AC15).
- [ ] Every search, including retries and searches that return no price, counts against and stays within the F10 cost caps. HoneyJar limits searches per request and refuses a search before calling the provider when a cap is reached; household-recorded prices remain available. The household pays each provider's search fees, in addition to model token costs, within the F10 cost caps, subject to D5 for Grok through the server-wide `XAI_API_KEY`. Customize shows the provider's search fee and states that the household pays it before search is enabled (F9 requirement 13, F9 search fees, AC19).
- [ ] Additive migrations apply on Postgres and PGLite (F9 AC17).

**Open questions**

- F9-R5 discards any price without a fetched source URL and checked-at time, while D2 and F9 requirements 4 and 7 include household-recorded `manual`, `receipt` and `transaction` prices, and AC5 shows missing values as "unknown". Are household-recorded prices without a source URL displayed and ranked?
- F9 AC19 says Customize states that the household pays the provider's search fee, but under D5 the operator's xAI account is billed for Grok searches. Which disclosure should Customize show for Grok?
- The PRD does not give the numeric limit on searches per request (F9 requirement 13) or the fetch size and time limits (F9 requirement 12). What values should apply?

**HJ-055 — F10.2: Claude, Gemini and OpenWebUI adapters with encrypted keys.**

- **Feature:** F10.2
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-053, HJ-054, HJ-002
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Add the Anthropic Claude, Google Gemini and OpenWebUI adapters, encrypted per-household keys, remaining adapters' web search, and their caps and disclosures ([F10](PRD.md#f10) slices).

**Acceptance criteria**

- [ ] Claude and Gemini adapters answer against mocked APIs with the same brief (F10 requirement 1, AC3).
- [ ] OpenWebUI posts to `<base>/api/chat/completions` with a bearer key; Ollama keeps `/api/chat`; local URLs are allowed by an explicit operator setting (F10 requirement 5, AC4).
- [ ] Per-household Anthropic, Gemini and OpenWebUI keys are sealed with the secret box as `hjs1:` envelopes under new purposes; cross-purpose opening fails. Keys never appear in browser responses, logs or errors (F10 requirement 4, AC6–AC7). Grok keeps the server-wide `XAI_API_KEY` (D5).
- [ ] Remaining adapters' built-in web search returns candidate prices with source URLs and usage; providers without built-in web search remain shown as unavailable for search, with no silent provider switch (F10 requirement 1, F10 slices; F9 requirement 7).
- [ ] New adapters enforce the per-household caps, record search calls and estimated search fees within those caps, and show data disclosures before being enabled (F10 requirements 8–9, AC9, AC11). Gemini may run several billed queries in one request (F9 search fees).
- [ ] New adapters reject invalid structured output and show specific timeout, auth, rate-limit and invalid-output messages without switching providers (F10 requirements 6–7, AC8, AC10).

**Open questions**

- F10.2 lists "remaining adapters' web search", but F9 requirement 7 uses local Ollama as an example of a provider with no built-in web search, and the PRD does not say whether OpenWebUI can search. Which remaining adapters are expected to support built-in web search?

**HJ-056 — F10.3: MCP compatibility, conformance fixes and per-service client tests.**

- **Feature:** F10.3
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-053, HJ-055
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Document MCP compatibility per client, fix conformance issues and run client tests ([F10](PRD.md#f10) requirement 10 and slices). Add OAuth only if the ChatGPT test shows it is needed (D6).

**Acceptance criteria**

- [ ] `initialize`, `tools/list` and `tools/call` work over POST with a bearer key; no key gives 401; a read key cannot call `add_transaction` (F10 AC12). AI agents get read-only MCP access (D7).
- [ ] ChatGPT: add the MCP URL and record whether a bearer key is accepted; pass is tools listed or documented "needs OAuth" (F10 AC13). OAuth is implemented only if this test shows it is needed (D6).
- [ ] Claude connector with a read-only bearer API key: tools are listed, `upcoming_bills` works, and `add_transaction` is absent (F10 AC14). Claude API MCP connector with `authorization_token` returns a tool result (F10 AC15).
- [ ] Gemini API remote MCP with an Authorization header returns `list_accounts`; Gemini app is recorded as unconfirmed (F10 AC16).
- [ ] xAI API remote MCP with `authorization` returns `spending_summary`; the grok.com connector result is recorded (F10 AC17).
- [ ] OpenWebUI MCP with Bearer auth connects and `list_jars` works; Ollama is recorded N/A (F10 AC18).
- [ ] MCP compatibility and limits are documented per client in `docs/api.md` (F10 requirement 10; F10 deployment / infrastructure needs).

**Open questions**

- Existing MCP keys have read and write scopes. Does D7 disable all write access through MCP, or does it require that AI agents receive only read-only keys while existing write keys remain available?

**HJ-057 — F9.2: Optional SearXNG and Brave search adapters.**

- **Feature:** F9.2
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-053, HJ-054
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Add self-hosted SearXNG and the Brave Search API as later optional price-source adapters ([F9](PRD.md#f9) requirement 7 and slices).

**Acceptance criteria**

- [ ] Both adapters plug into the F9 price-source interface and remain optional; F9.1 continues to work through provider built-in web search without either one (F9 requirement 7, AC16, AC18).
- [ ] SearXNG is self-hosted with `json` enabled in `search.formats`; the Brave key is sealed in the secret box (F9 deployment / infrastructure needs).
- [ ] Found prices meet F9-R5: fetched source URL from search results, verified through the URL safety check, with the fetch's checked-at time (F9 requirements 4–5, 12).
- [ ] Lookups remain opt-in; queries contain only item text and optional ZIP or store name; searches respect the F10 cost caps. Household-recorded prices remain available for stores with no reliable source (F9 requirements 7, 11–13; D2).
- [ ] Egress goes only to chosen hosts, and each external source gets a `docs/connectors.md` section when shipped (F9 deployment / infrastructure needs).

**Open questions**

- Brave search is priced per request (F9 external facts). Which fee does a Brave search record against the F10 cost caps? Also, a self-hosted SearXNG may be on a local address: does the explicit operator setting for local URLs (F10 requirement 5) apply to it?

**HJ-058 — F9.3: Retailer adapters, read-only MCP list tools and scheduled price refresh.**

- **Feature:** F9.3
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-054, P2 job runner (PRD §3.1)
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Build the final [F9](PRD.md#f9) slice: retailer adapters, MCP read tools for lists, and scheduled price refresh, which needs the P2 job runner.

**Acceptance criteria**

- [ ] Retailer adapters are pluggable price sources and follow retailer terms (F9 requirements 7–8).
- [ ] Kroger prices are shown for Kroger only and excluded from cross-retailer ranking, pending a closer reading of its terms (F9 requirement 8, D3). Stores with no reliable source use household-recorded prices (D2).
- [ ] MCP list tools are read-only; AI agents get read-only MCP access (F9 slices; F10 requirement 10, D7).
- [ ] Scheduled refresh runs on the P2 job runner (PRD §3.1), whose job-using features are tested under both `HONEYJAR_JOBS=inprocess` and `HONEYJAR_JOBS=http` (PRD §4).
- [ ] Refreshed prices meet F9-R5 and the URL safety check; refresh respects the separate opt-in lookup switch, sends only item text and optional ZIP or store name, and stays within the F10 cost caps, counting retries and searches with no price (F9 requirements 5, 11–13). The household pays each provider's search fees within those caps, subject to D5 for Grok.

**Open questions**

- The PRD does not name which retailer adapters to build in F9.3 or define the default refresh schedule. Which retailers and which schedule should F9.3 use? D3 is pending a closer reading of Kroger's terms.
- F9 requirement 3 says push or email reminders wait for the P2 job runner, but the F9.3 slice does not list them. Are reminders part of F9.3?

**HJ-059 — F10 test suite: provider contracts, secrets, caps, MCP conformance and egress.**

- **Feature:** F10
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-053, HJ-055, HJ-056
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Write the automated F10 tests and record the manual client matrix, per [F10](PRD.md#f10) Testing requirements.

**Acceptance criteria**

- [ ] Provider contract suite with mocked HTTP (F10 AC1, AC3–AC5, AC8, AC10).
- [ ] Golden tests for existing Grok, OpenAI and Ollama providers (F10 AC2).
- [ ] Secret-box purpose and redaction tests (F10 AC6–AC7).
- [ ] Cap tests (F10 AC9).
- [ ] MCP conformance tests (F10 AC12).
- [ ] Manual client matrix recorded (F10 AC13–AC18).
- [ ] Egress tests.
- [ ] All new test files are wired into the test scripts in `package.json` and run in `npm test` (PRD §4).

**HJ-060 — F9 test suite: cadence, pricing, provenance, links, safety and egress.**

- **Feature:** F9
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-054, HJ-057, HJ-058
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Write the automated F9 tests, per [F9](PRD.md#f9) Testing requirements.

**Acceptance criteria**

- [ ] Unit tests for cadence, unit price, allocation limits and the provenance filter, including F9-R5 (F9 AC3, AC6–AC9).
- [ ] Integration tests for link scenarios and rollover (F9 AC3–AC4, AC9–AC12).
- [ ] Egress tests (F9 AC1, AC13, AC19).
- [ ] SSRF, redirect, injection and escaping tests (F9 AC14–AC15).
- [ ] Remaining F9 acceptance criteria are verified (F9 AC2, AC5, AC16–AC18), including migrations on Postgres and PGLite.
- [ ] New test files are added to the `test:app` list in `package.json` (F9 testing requirements; PRD §4).

**HJ-061 — F10 docs: connectors, adapters and MCP compatibility.**

- **Feature:** F10
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-053, HJ-055, HJ-056
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Document the shipped F10 integrations, per [F10](PRD.md#f10) Deployment / infrastructure needs and requirement 10, and §1.2 item 6.

**Acceptance criteria**

- [ ] `docs/connectors.md` and `docs/api.md` are updated to match the shipped F10 code.
- [ ] MCP compatibility is documented per client from the recorded client matrix (F10 requirement 10, AC13–AC18), including read-only access for AI agents (D7) and the D6 decision on OAuth.
- [ ] The provider interface and registry are documented in `docs/adapters.md` (§1.2 item 6).
- [ ] Docs describe provider key storage, the server-wide `XAI_API_KEY` (D5), the operator setting for local URLs, cost caps, and network and hosting needs from the F10 deployment / infrastructure note below.
- [ ] Doc-drift and relative-link checks pass.

**HJ-062 — F9 docs: shopping lists and price sources.**

- **Feature:** F9
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-054, HJ-057, HJ-058
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Document the shipped F9 shopping list and each external price source, per [F9](PRD.md#f9) Deployment / infrastructure needs and §1.2 item 6.

**Acceptance criteria**

- [ ] `docs/connectors.md` has a section per external source when shipped, including provider built-in web search, optional SearXNG and Brave, and retailer adapters.
- [ ] Docs describe search fees and state that the household pays each provider's search fees, in addition to model token costs, within the F10 cost caps, and that Grok through the server-wide `XAI_API_KEY` is billed to the operator's xAI account (F9 search fees, D5).
- [ ] Docs describe household-recorded prices (D2), Kroger prices shown but excluded from cross-retailer ranking (D3), and read-only MCP list tools (D7).
- [ ] Price-source adapters are documented in `docs/adapters.md` (§1.2 item 6); MCP list tools are documented in `docs/api.md`.
- [ ] Doc-drift and relative-link checks pass.

**HJ-063 — QA: review and verify F10.**

- **Feature:** F10
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-053, HJ-055, HJ-056, HJ-059, HJ-061
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Review and verify F10 against [F10](PRD.md#f10) AC1–AC18.

**Acceptance criteria**

- [ ] F10 AC1–AC18 pass, including the manual client matrix; OAuth exists only if the ChatGPT test showed it was needed (D6).
- [ ] D5 and D7 are verified: Grok keeps the server-wide `XAI_API_KEY`, and AI agents get read-only MCP access.
- [ ] The F10 testing requirements and deployment / infrastructure needs are met; additive migrations apply on Postgres and PGLite (PRD §4); test files are wired into `package.json`.

**HJ-064 — QA: review and verify F9.**

- **Feature:** F9
- **Owner:** -
- **Status:** [Backlog]
- **Depends on:** HJ-054, HJ-057, HJ-058, HJ-060, HJ-062
- **Note:** Queued behind P4; do not start until P4 work is done.

**Description.** Review and verify F9 against [F9](PRD.md#f9) AC1–AC19.

**Acceptance criteria**

- [ ] F9 AC1–AC19 pass, and every found price meets F9-R5.
- [ ] D2, D3, D5 and D7 are verified where they apply to shopping.
- [ ] The F9 testing requirements and deployment / infrastructure needs are met; migrations apply on Postgres and PGLite; new test files are in `test:app`.
