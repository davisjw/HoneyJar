/**
 * HJ-038 — 100k-row benchmark for GET /transactions?limit=200 (F3a AC3).
 *
 * Run (requires DATABASE_URL pointing at Postgres; not part of npm test / CI):
 *   DATABASE_URL=postgres://honeyjar:honeyjar@127.0.0.1:5432/honeyjar node scripts/bench-transactions.mjs
 *
 * When DATABASE_URL is unset or blank, prints a message and exits 0.
 *
 * Seeds 100,000 personal-jar transactions into a dedicated temporary schema
 * after applying migrations/*.sql, then times handlePublicApi for
 * GET /api/v1/transactions?limit=200 — first page and subsequent cursor pages.
 * Pass threshold: p95 < 300 ms. Exits 1 if p95 >= 300 ms. Drops the temporary
 * schema on the way out.
 */
import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import pg from "pg";
import { createServer } from "vite";
import { pendingMigrations } from "./migration-plan.mjs";

const ROW_COUNT = 100_000;
const PAGE_LIMIT = 200;
const P95_LIMIT_MS = 300;
const FIRST_PAGE_SAMPLES = 40;
const WARMUP_FIRST_PAGES = 5;
const API_KEY_COUNT = 16;
const USER_ID = `hj038_${randomBytes(4).toString("hex")}`;
const LEDGER_ID = `p_${USER_ID}_home`;
const ACCOUNT_ID = "checking";

const root = path.resolve(import.meta.dirname, "..");
const rawUrl = typeof process.env.DATABASE_URL === "string" ? process.env.DATABASE_URL.trim() : "";

if (!rawUrl) {
  console.log(
    "bench-transactions: DATABASE_URL is not set. This benchmark needs Postgres; skipping.",
  );
  process.exit(0);
}

function quoteIdent(name) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error(`unsafe SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

function withSearchPath(connectionString, schema) {
  const url = new URL(connectionString);
  url.searchParams.set("options", `-csearch_path=${schema}`);
  return url.toString();
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)];
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

function formatStats(label, stats) {
  return `${label}: n=${stats.n}  p50=${stats.p50.toFixed(1)}ms  p95=${stats.p95.toFixed(1)}ms  max=${stats.max.toFixed(1)}ms`;
}

async function applyMigrations(client) {
  const dir = path.join(root, "migrations");
  const entries = await readdir(dir);
  await client.query(
    "create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const applied = (await client.query("select name from _migrations")).rows.map((row) => row.name);
  for (const { name } of pendingMigrations(entries, applied)) {
    const text = await readFile(path.join(dir, name), "utf8");
    await client.query("begin");
    try {
      await client.query(text);
      await client.query("insert into _migrations (name) values ($1)", [name]);
      await client.query("commit");
    } catch (err) {
      await client.query("rollback");
      throw err;
    }
  }
}

async function connect(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  return client;
}

/** Isolate tables in a throwaway schema so the caller's public book is untouched. */
async function openIsolatedTarget(sourceUrl) {
  const schemaName = `hj038_bench_${randomBytes(6).toString("hex")}`;
  const client = await connect(sourceUrl);
  try {
    await client.query(`create schema ${quoteIdent(schemaName)}`);
  } finally {
    await client.end();
  }
  return {
    kind: "schema",
    name: schemaName,
    url: withSearchPath(sourceUrl, schemaName),
    sourceUrl,
  };
}

async function dropIsolatedTarget(target) {
  if (!target) return;
  const client = await connect(target.sourceUrl);
  try {
    await client.query(`drop schema if exists ${quoteIdent(target.name)} cascade`);
  } finally {
    await client.end();
  }
}

async function seed(client, tokens) {
  await client.query(
    `insert into ledgers (id, user_id, name, tax_form, activity, archived, sort, kind)
     values ($1, $2, 'Home', '', '', false, 0, 'personal')`,
    [LEDGER_ID, USER_ID],
  );
  await client.query(
    `insert into accounts (id, user_id, name, kind, ledger_id)
     values ($1, $2, 'Checking', 'checking', $3)`,
    [ACCOUNT_ID, USER_ID, LEDGER_ID],
  );

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const hash = createHash("sha256").update(token).digest("hex");
    await client.query(
      `insert into api_keys (id, user_id, name, prefix, token_hash, scope)
       values ($1, $2, $3, 'hj_bench', $4, 'read')`,
      [`k_${USER_ID}_${i}`, USER_ID, `bench-${i}`, hash],
    );
  }

  const started = performance.now();
  await client.query(
    `insert into transactions (
       id, user_id, account_id, category_id, posted_on, amount_cents,
       merchant, memo, pending, tax_schedule, tax_line, reviewed, source,
       person_id, tags, ledger_id
     )
     select
       'bench-' || lpad(g::text, 6, '0'),
       $1,
       $2,
       null,
       date '2018-01-01' + ((g - 1) % 2920),
       -100 - (g % 5000),
       'Merchant ' || (g % 250),
       '',
       false,
       '',
       '',
       true,
       'manual',
       null,
       '[]',
       $3
     from generate_series(1, $4) as g`,
    [USER_ID, ACCOUNT_ID, LEDGER_ID, ROW_COUNT],
  );
  await client.query("analyze transactions");
  const count = Number(
    (await client.query("select count(*)::int as n from transactions where user_id = $1", [USER_ID]))
      .rows[0].n,
  );
  if (count !== ROW_COUNT) {
    throw new Error(`seeded ${count} rows, expected ${ROW_COUNT}`);
  }
  return performance.now() - started;
}

function makeCaller(handlePublicApi, tokens) {
  let i = 0;
  return async function call(pathname) {
    const token = tokens[i % tokens.length];
    i += 1;
    return handlePublicApi(
      new Request(`http://honeyjar.test${pathname}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
  };
}

async function readPage(call, pathname) {
  const started = performance.now();
  const response = await call(pathname);
  const body = await response.json();
  const ms = performance.now() - started;
  if (response.status !== 200) {
    throw new Error(`GET ${pathname} -> ${response.status} ${JSON.stringify(body)}`);
  }
  if (!Array.isArray(body.transactions)) {
    throw new Error(`GET ${pathname} returned no transactions array`);
  }
  return { ms, body };
}

async function main() {
  let target;
  let vite;
  let seedClient;
  let failed = false;

  try {
    target = await openIsolatedTarget(rawUrl);
    process.env.DATABASE_URL = target.url;

    seedClient = await connect(target.url);
    await applyMigrations(seedClient);

    const tokens = Array.from({ length: API_KEY_COUNT }, (_, i) => `hj_bench_${USER_ID}_${i}`);
    const seedMs = await seed(seedClient, tokens);
    await seedClient.end();
    seedClient = undefined;

    vite = await createServer({
      root,
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "error",
    });
    const api = await vite.ssrLoadModule("/src/lib/honey/public-api.server.ts");
    const call = makeCaller(api.handlePublicApi, tokens);

    const versionClient = await connect(target.url);
    const version = (await versionClient.query("select version() as v")).rows[0].v;
    await versionClient.end();

    console.log(`bench-transactions: ${version}`);
    console.log(
      `bench-transactions: isolated ${target.kind} ${target.name}; seeded ${ROW_COUNT} rows in ${seedMs.toFixed(0)}ms`,
    );

    for (let i = 0; i < WARMUP_FIRST_PAGES; i += 1) {
      const warm = await readPage(call, `/api/v1/transactions?limit=${PAGE_LIMIT}`);
      if (warm.body.transactions.length !== PAGE_LIMIT) {
        throw new Error(`warmup page had ${warm.body.transactions.length} rows`);
      }
    }

    const firstPageMs = [];
    for (let i = 0; i < FIRST_PAGE_SAMPLES; i += 1) {
      const page = await readPage(call, `/api/v1/transactions?limit=${PAGE_LIMIT}`);
      if (page.body.transactions.length !== PAGE_LIMIT) {
        throw new Error(`first page had ${page.body.transactions.length} rows`);
      }
      if (typeof page.body.nextCursor !== "string") {
        throw new Error("first page missing nextCursor");
      }
      firstPageMs.push(page.ms);
    }

    const cursorPageMs = [];
    let cursor = null;
    let pagesWalked = 0;
    let rowsSeen = 0;
    const firstWalk = await readPage(call, `/api/v1/transactions?limit=${PAGE_LIMIT}`);
    pagesWalked += 1;
    rowsSeen += firstWalk.body.transactions.length;
    cursor = firstWalk.body.nextCursor;

    while (cursor) {
      const page = await readPage(
        call,
        `/api/v1/transactions?limit=${PAGE_LIMIT}&cursor=${encodeURIComponent(cursor)}`,
      );
      cursorPageMs.push(page.ms);
      pagesWalked += 1;
      rowsSeen += page.body.transactions.length;
      cursor = page.body.nextCursor;
      if (page.body.transactions.length === 0) {
        throw new Error("cursor page returned 0 rows");
      }
    }

    if (rowsSeen !== ROW_COUNT) {
      throw new Error(`walked ${rowsSeen} unique-path rows, expected ${ROW_COUNT}`);
    }

    const first = summarize(firstPageMs);
    const cursors = summarize(cursorPageMs);
    const all = summarize([...firstPageMs, ...cursorPageMs]);

    console.log(`bench-transactions: rows=${ROW_COUNT}  pages timed first=${first.n} cursor=${cursors.n}  walk pages=${pagesWalked}`);
    console.log(formatStats("first page", first));
    console.log(formatStats("cursor pages", cursors));
    console.log(formatStats("all timed pages", all));
    console.log(`bench-transactions: pass threshold p95 < ${P95_LIMIT_MS}ms`);

    if (first.p95 >= P95_LIMIT_MS || cursors.p95 >= P95_LIMIT_MS || all.p95 >= P95_LIMIT_MS) {
      console.error(
        `bench-transactions: FAIL p95 first=${first.p95.toFixed(1)}ms cursor=${cursors.p95.toFixed(1)}ms all=${all.p95.toFixed(1)}ms (limit ${P95_LIMIT_MS}ms)`,
      );
      failed = true;
    } else {
      console.log("bench-transactions: PASS");
    }
  } catch (err) {
    failed = true;
    console.error("bench-transactions: failed:", err instanceof Error ? err.stack || err.message : err);
  } finally {
    if (seedClient) {
      try {
        await seedClient.end();
      } catch {
        // Connection may already be closed.
      }
    }
    if (vite) {
      try {
        await vite.close();
      } catch {
        // Vite close is best-effort before dropping the isolated schema.
      }
    }
    try {
      await dropIsolatedTarget(target);
      if (target) {
        console.log(`bench-transactions: cleaned up ${target.kind} ${target.name}`);
      }
    } catch (err) {
      failed = true;
      console.error(
        "bench-transactions: cleanup failed:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  process.exit(failed ? 1 : 0);
}

await main();
