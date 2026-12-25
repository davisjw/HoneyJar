import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { encodeTxnCursor } from "./txn-cursor.ts";
import { canonicalTransactionFilters, normalizeTransactionQuery } from "./txn-query.ts";
import { pagePersonalTransactions, pagePublicTransactions } from "./public-txn.ts";
import type { TransactionSql } from "./txn-store-sql.ts";
import type { Txn } from "./types.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const USER = "ada";
const HOME = "p_ada_home";
const SHOP = "b_ada_shop";

type Harness = {
  query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  sql: TransactionSql;
  queries: () => string[];
  resetQueries: () => void;
  close: () => Promise<void>;
};

type SeedTxn = {
  id: string;
  postedOn: string;
  ledgerId?: string;
  accountId?: string;
  categoryId?: string | null;
  personId?: string | null;
  source?: string;
  merchant?: string;
  tags?: string;
  amountCents?: number;
};

async function migrationFiles(): Promise<{ name: string; sql: string }[]> {
  const dir = path.join(root, "migrations");
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  const files = [];
  for (const name of names) {
    files.push({ name, sql: await readFile(path.join(dir, name), "utf8") });
  }
  return files;
}

function harnessFrom(
  run: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>,
  close: () => Promise<void>,
): Harness {
  const queries: string[] = [];
  return {
    query: (text, params) => run(text, params),
    sql: {
      async query<T>(text: string, params?: unknown[]) {
        queries.push(text);
        return run(text, params) as Promise<T[]>;
      },
    },
    queries: () => queries,
    resetQueries: () => {
      queries.length = 0;
    },
    close,
  };
}

async function openPglite(): Promise<Harness> {
  const db = new PGlite();
  await db.waitReady;
  for (const file of await migrationFiles()) await db.exec(file.sql);
  return harnessFrom(
    async (text, params) => {
      const result = await db.query(text, params ?? []);
      return result.rows as Record<string, unknown>[];
    },
    () => db.close(),
  );
}

async function openPostgres(databaseUrl: string): Promise<Harness> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  let started = false;
  try {
    await client.query("begin");
    started = true;
    for (const file of await migrationFiles()) await client.query(file.sql);
    return harnessFrom(
      async (text, params) => {
        const result = await client.query(text, params ?? []);
        return result.rows as Record<string, unknown>[];
      },
      async () => {
        await client.query("rollback");
        await client.end();
      },
    );
  } catch (error) {
    if (started) await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
    throw error;
  }
}

async function seedBooks(h: Harness) {
  await h.query(`insert into profiles (user_id, display_name) values ($1, $2)`, [USER, "Ada"]);
  await h.query(
    `insert into ledgers (id, user_id, name, tax_form, activity, archived, sort, kind)
     values ($1, $2, 'Home', '', '', false, 0, 'personal'),
            ($3, $2, 'Shop', 'C', '', false, 1, 'business')`,
    [HOME, USER, SHOP],
  );
}

async function insertTxn(h: Harness, row: SeedTxn) {
  await h.query(
    `insert into transactions (
      id, user_id, account_id, category_id, posted_on, amount_cents,
      merchant, memo, pending, tax_schedule, tax_line, reviewed, source, person_id, tags, ledger_id
    ) values ($1,$2,$3,$4,$5,$6,$7,'',false,'','',true,$8,$9,$10,$11)`,
    [
      row.id,
      USER,
      row.accountId ?? "checking",
      row.categoryId ?? null,
      row.postedOn,
      row.amountCents ?? -100,
      row.merchant ?? row.id,
      row.source ?? "manual",
      row.personId ?? null,
      row.tags ?? "[]",
      row.ledgerId ?? HOME,
    ],
  );
}

function params(query: Record<string, string | string[]>): URLSearchParams {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) for (const item of value) search.append(key, item);
    else search.set(key, value);
  }
  return search;
}

async function mustPage(
  h: Harness,
  query: Record<string, string | string[]>,
  ledgerId = HOME,
) {
  const page =
    ledgerId === HOME
      ? await pagePersonalTransactions(h.sql, USER, params(query))
      : await pagePublicTransactions(h.sql, USER, params(query), ledgerId);
  assert.equal(page.ok, true, JSON.stringify(page));
  if (!page.ok) throw new Error("page");
  return page;
}

function oldPage1(rows: SeedTxn[], from: string, to: string, limit: number): string[] {
  const toBound = to || "9999-99-99";
  return rows
    .filter((row) => (row.ledgerId ?? HOME) === HOME)
    .filter((row) => (!from || row.postedOn >= from) && row.postedOn <= toBound)
    .sort((a, b) => {
      if (a.postedOn !== b.postedOn) return a.postedOn < b.postedOn ? 1 : -1;
      if ((a.merchant ?? a.id) !== (b.merchant ?? b.id)) {
        return (a.merchant ?? a.id) < (b.merchant ?? b.id) ? -1 : 1;
      }
      return 0;
    })
    .slice(0, limit)
    .map((row) => row.id);
}

function assertNoWorkspaceLoad(queries: string[]) {
  const joined = queries.join("\n").toLowerCase();
  assert.equal(
    queries.some((sql) => /select \* from transactions/i.test(sql)),
    false,
  );
  for (const table of [
    "profiles",
    "accounts",
    "categories",
    "people",
    "bills",
    "documents",
    "goals",
  ]) {
    assert.equal(joined.includes(`from ${table}`), false, table);
  }
}

function registerSuite(label: string, open: () => Promise<Harness>, skip?: string | false) {
  describe(label, { skip: skip || false, concurrency: 1 }, () => {
    let h: Harness;

    before(async () => {
      h = await open();
      await seedBooks(h);
    });

    after(async () => {
      await h?.close();
    });

    it("pages 1,234 personal rows in 7 pages of 200 and stays stable after a newer insert", async () => {
      const ids: string[] = [];
      for (let i = 0; i < 1234; i += 1) {
        const day = String((i % 28) + 1).padStart(2, "0");
        const month = String((Math.floor(i / 28) % 12) + 1).padStart(2, "0");
        const year = 2020 + Math.floor(i / (28 * 12));
        const id = `t${String(i).padStart(4, "0")}`;
        ids.push(id);
        await insertTxn(h, { id, postedOn: `${year}-${month}-${day}`, merchant: id });
      }
      await insertTxn(h, {
        id: "shop-only",
        postedOn: "2026-12-31",
        ledgerId: SHOP,
        merchant: "Shop",
      });

      h.resetQueries();
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      let inserted = false;
      do {
        const query: Record<string, string> = { limit: "200" };
        if (cursor) query.cursor = cursor;
        const page = await mustPage(h, query);
        pages += 1;
        seen.push(...page.transactions.map((row) => row.id));
        cursor = page.nextCursor;
        if (!inserted) {
          await insertTxn(h, { id: "newer", postedOn: "2026-12-25", merchant: "Newer" });
          inserted = true;
        }
      } while (cursor);

      assert.equal(pages, 7);
      assert.equal(seen.length, 1234);
      assert.equal(new Set(seen).size, 1234);
      assert.deepEqual([...seen].sort(), [...ids].sort());
      assert.equal(seen.includes("shop-only"), false);
      assert.equal(seen.includes("newer"), false);
      assertNoWorkspaceLoad(h.queries());
      assert.equal(
        h.queries().some((sql) => /from transactions/i.test(sql)),
        true,
      );
    });

    it("keeps page 1 of from/to/limit the same as the previous in-memory slice", async () => {
      const fixture: SeedTxn[] = [
        { id: "a1", postedOn: "2026-03-05", merchant: "Alpha" },
        { id: "a2", postedOn: "2026-03-04", merchant: "Bravo" },
        { id: "a3", postedOn: "2026-03-03", merchant: "Charlie" },
        { id: "a4", postedOn: "2026-03-02", merchant: "Delta" },
        { id: "a5", postedOn: "2026-03-01", merchant: "Echo" },
        { id: "a6", postedOn: "2026-02-01", merchant: "Foxtrot" },
      ];
      for (const row of fixture) await insertTxn(h, row);

      const page = await mustPage(h, { from: "2026-03-01", to: "2026-03-04", limit: "2" });
      assert.deepEqual(
        page.transactions.map((row) => row.id),
        oldPage1(fixture, "2026-03-01", "2026-03-04", 2),
      );
      assert.equal(page.transactions.length, 2);
      assert.ok(page.nextCursor);

      const defaults = await mustPage(h, { from: "2026-03-02", to: "2026-03-05" });
      assert.deepEqual(
        defaults.transactions.map((row) => row.id),
        oldPage1(fixture, "2026-03-02", "2026-03-05", 50),
      );
    });

    it("returns 400 cursor_mismatch for a bad or reused cursor", async () => {
      const first = await mustPage(h, { limit: "1", from: "2026-03-01", to: "2026-03-05" });
      assert.ok(first.nextCursor);
      const bad = await pagePersonalTransactions(h.sql, USER, params({ cursor: "not-a-cursor" }));
      assert.deepEqual(bad, { ok: false, status: 400, error: "cursor_mismatch" });

      const mismatched = await pagePersonalTransactions(
        h.sql,
        USER,
        params({
          cursor: first.nextCursor ?? "",
          from: "2026-03-01",
          to: "2026-03-04",
          limit: "1",
        }),
      );
      assert.deepEqual(mismatched, { ok: false, status: 400, error: "cursor_mismatch" });

      const parsed = normalizeTransactionQuery({ from: "2026-01-01" });
      assert.equal(parsed.ok, true);
      if (!parsed.ok) return;
      const foreign = encodeTxnCursor(
        { postedOn: "2026-03-05", id: "a1" },
        canonicalTransactionFilters(parsed.query),
      );
      const reused = await pagePersonalTransactions(
        h.sql,
        USER,
        params({ cursor: foreign, from: "2026-03-01" }),
      );
      assert.deepEqual(reused, { ok: false, status: 400, error: "cursor_mismatch" });
    });

    it("rejects a negative limit, categoryId=none, and treats a blank tag as absent", async () => {
      const negative = await pagePersonalTransactions(h.sql, USER, params({ limit: "-1" }));
      assert.deepEqual(negative, { ok: false, status: 400, error: "invalid_limit" });

      const none = await pagePersonalTransactions(h.sql, USER, params({ categoryId: "none" }));
      assert.deepEqual(none, { ok: false, status: 400, error: "invalid_filter" });

      await insertTxn(h, {
        id: "tagged",
        postedOn: "2026-04-02",
        merchant: "Tagged",
        tags: '["rent"]',
        categoryId: "rent",
        personId: "ada",
        accountId: "checking",
        source: "import",
      });
      await insertTxn(h, {
        id: "plain",
        postedOn: "2026-04-01",
        merchant: "Plain",
        categoryId: null,
        personId: null,
      });

      const blankTag = await mustPage(h, { tag: "   ", from: "2026-04-01", to: "2026-04-02" });
      assert.deepEqual(
        blankTag.transactions.map((row) => row.id),
        ["tagged", "plain"],
      );

      const alias = await mustPage(h, { tags: "rent", from: "2026-04-01", to: "2026-04-02" });
      assert.deepEqual(
        alias.transactions.map((row) => row.id),
        ["tagged"],
      );

      const rent = await mustPage(h, { tag: "rent", from: "2026-04-01", to: "2026-04-02" });
      assert.deepEqual(
        rent.transactions.map((row) => row.id),
        ["tagged"],
      );

      const uncategorized = await mustPage(h, {
        categoryId: "uncategorized",
        from: "2026-04-01",
        to: "2026-04-02",
      });
      assert.deepEqual(
        uncategorized.transactions.map((row) => row.id),
        ["plain"],
      );

      const jar = await pagePublicTransactions(h.sql, USER, params({ limit: "50" }), SHOP);
      assert.equal(jar.ok, true);
      if (!jar.ok) return;
      assert.deepEqual(
        jar.transactions.map((row: Txn) => row.id),
        ["shop-only"],
      );
      assert.equal(jar.nextCursor, null);
    });
  });
}

describe("HTTP transaction paging", () => {
  it("wires GET /transactions through the normalizer and SQL store, with no handler SQL", () => {
    const api = readFileSync(new URL("./public-api.server.ts", import.meta.url), "utf8");
    const helper = readFileSync(new URL("./public-txn.ts", import.meta.url), "utf8");
    const txAt = api.indexOf('path === "/transactions"');
    const loadAt = api.indexOf("loadWorkspace(userId)");
    assert.ok(txAt >= 0 && loadAt > txAt);
    assert.match(api, /pagePersonalTransactions/);
    assert.match(api, /pagePublicTransactions/);
    assert.match(api, /nextCursor/);
    assert.doesNotMatch(api, /Math\.min\(200, Number\(url\.searchParams\.get\("limit"/);
    assert.doesNotMatch(api, /select \* from transactions|from transactions/i);
    assert.match(helper, /normalizeTransactionQuery/);
    assert.match(helper, /sqlTransactionStore/);
    assert.doesNotMatch(helper, /loadWorkspace|data\.server/);
    const mcp = readFileSync(new URL("./mcp-tools.ts", import.meta.url), "utf8");
    assert.doesNotMatch(mcp, /pagePersonalTransactions|sqlTransactionStore|nextCursor/);
  });

  registerSuite("on PGLite", openPglite);

  const pgUrl =
    process.env.HONEYJAR_MIGRATION_DATABASE_URL || process.env.HONEYJAR_TEST_DATABASE_URL;
  registerSuite(
    "on Postgres",
    () => openPostgres(pgUrl ?? ""),
    pgUrl ? false : "set HONEYJAR_MIGRATION_DATABASE_URL to run the Postgres HTTP paging suite",
  );
});
