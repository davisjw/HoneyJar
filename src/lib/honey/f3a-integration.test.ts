import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { parseTags } from "./calc.ts";
import { declaredQueryFromArgs, TOOLS } from "./mcp-tools.ts";
import { pagePersonalTransactions, pagePublicTransactions } from "./public-txn.ts";
import type { Txn } from "./types.ts";
import type { TransactionSql } from "./txn-store-sql.ts";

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

function postgresUrl(): string {
  for (const key of [
    "DATABASE_URL",
    "HONEYJAR_MIGRATION_DATABASE_URL",
    "HONEYJAR_TEST_DATABASE_URL",
  ]) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return "";
}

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

async function mustPage(h: Harness, query: Record<string, string | string[]>) {
  const page = await pagePersonalTransactions(h.sql, USER, params(query));
  assert.equal(page.ok, true, JSON.stringify(page));
  if (!page.ok) throw new Error("page");
  return page;
}

function asTxn(row: SeedTxn): Txn {
  return {
    id: row.id,
    accountId: row.accountId ?? "checking",
    categoryId: row.categoryId ? row.categoryId : null,
    postedOn: row.postedOn,
    amountCents: row.amountCents ?? -100,
    merchant: row.merchant ?? row.id,
    memo: "",
    pending: false,
    taxSchedule: "",
    taxLine: "",
    reviewed: true,
    source: row.source ?? "manual",
    personId: row.personId ? row.personId : null,
    tags: parseTags(row.tags ?? "[]"),
  };
}

/** In-app register filter from money.tsx:192-204, plus API source and AND tags. */
function registerKeeps(
  txn: Txn,
  filters: {
    categoryId?: string;
    personId?: string;
    tags?: string[];
    from?: string;
    to?: string;
    accountId?: string;
    source?: string;
  },
): boolean {
  const categoryId = filters.categoryId === "uncategorized" ? "none" : (filters.categoryId ?? "");
  const who = filters.personId ?? "";
  if (categoryId === "none" && txn.categoryId) return false;
  if (categoryId && categoryId !== "none" && txn.categoryId !== categoryId) return false;
  if (filters.accountId && txn.accountId !== filters.accountId) return false;
  if (who === "household" && txn.personId) return false;
  if (who && who !== "household" && txn.personId !== who) return false;
  for (const tag of filters.tags ?? []) {
    if (tag && !txn.tags.some((item) => item.toLowerCase() === tag.toLowerCase())) return false;
  }
  if (filters.from && txn.postedOn < filters.from) return false;
  if (filters.to && txn.postedOn > filters.to) return false;
  if (filters.source && txn.source !== filters.source) return false;
  return true;
}

function byKeyset(
  a: { postedOn: string; id: string },
  b: { postedOn: string; id: string },
): number {
  if (a.postedOn !== b.postedOn) return a.postedOn < b.postedOn ? 1 : -1;
  if (a.id !== b.id) return a.id < b.id ? 1 : -1;
  return 0;
}

function assertNoWorkspaceLoad(queries: string[]) {
  const joined = queries.join("\n").toLowerCase();
  assert.equal(
    queries.some((sql) => /select \* from transactions/i.test(sql)),
    false,
  );
  assert.equal(
    queries.some((sql) => /order by posted_on desc, merchant/i.test(sql)),
    false,
  );
  for (const table of ["profiles", "accounts", "categories", "people", "bills", "documents"]) {
    assert.equal(joined.includes(`from ${table}`), false, table);
  }
}

const FILTER_ROWS: SeedTxn[] = [
  {
    id: "b",
    postedOn: "2026-03-02",
    tags: '["Trip","kids"]',
    categoryId: "groceries",
    personId: "ada",
    accountId: "checking",
    source: "manual",
  },
  {
    id: "a",
    postedOn: "2026-03-02",
    tags: '["Trip"]',
    categoryId: "groceries",
    personId: "ada",
    accountId: "savings",
    source: "manual",
  },
  {
    id: "c",
    postedOn: "2026-03-01",
    tags: '["kids"]',
    categoryId: null,
    personId: null,
    accountId: "checking",
    source: "manual",
  },
  {
    id: "d",
    postedOn: "2026-02-01",
    tags: '["Rent","Kids"]',
    categoryId: "rent",
    personId: "bea",
    accountId: "checking",
    source: "import",
  },
  {
    id: "f",
    postedOn: "2026-04-01",
    tags: '["Trip","kids"]',
    categoryId: "groceries",
    personId: "ada",
    accountId: "checking",
    source: "api",
  },
  {
    id: "g",
    postedOn: "2026-01-15",
    tags: "[]",
    categoryId: "groceries",
    personId: null,
    accountId: "cash",
    source: "manual",
  },
];

type FilterCase = {
  name: string;
  query: Record<string, string | string[]>;
  register: {
    categoryId?: string;
    personId?: string;
    tags?: string[];
    from?: string;
    to?: string;
    accountId?: string;
    source?: string;
  };
};

const FILTER_CASES: FilterCase[] = [
  { name: "from", query: { from: "2026-03-01" }, register: { from: "2026-03-01" } },
  { name: "to", query: { to: "2026-02-15" }, register: { to: "2026-02-15" } },
  { name: "accountId", query: { accountId: "savings" }, register: { accountId: "savings" } },
  {
    name: "categoryId",
    query: { categoryId: "groceries" },
    register: { categoryId: "groceries" },
  },
  { name: "personId", query: { personId: "bea" }, register: { personId: "bea" } },
  {
    name: "repeatable tag",
    query: { tag: ["TRIP", "kids"] },
    register: { tags: ["TRIP", "kids"] },
  },
  { name: "source", query: { source: "import" }, register: { source: "import" } },
  {
    name: "from to account person tags source",
    query: {
      from: "2026-03-01",
      to: "2026-04-01",
      accountId: "checking",
      personId: "ada",
      tag: ["trip", "kids"],
      source: "manual",
    },
    register: {
      from: "2026-03-01",
      to: "2026-04-01",
      accountId: "checking",
      personId: "ada",
      tags: ["trip", "kids"],
      source: "manual",
    },
  },
  {
    name: "category person tag",
    query: { categoryId: "groceries", personId: "ada", tag: "trip" },
    register: { categoryId: "groceries", personId: "ada", tags: ["trip"] },
  },
];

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

    it("AC1: pages keyset cursors until nextCursor is null with no duplicates or drops", async () => {
      const ids: string[] = [];
      for (let i = 0; i < 25; i += 1) {
        const id = `p${String(i).padStart(2, "0")}`;
        const day = String((i % 9) + 1).padStart(2, "0");
        ids.push(id);
        await insertTxn(h, { id, postedOn: `2026-05-${day}` });
      }
      h.resetQueries();
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      let inserted = false;
      do {
        const query: Record<string, string> = { limit: "7", from: "2026-05-01", to: "2026-05-09" };
        if (cursor) query.cursor = cursor;
        const page = await mustPage(h, query);
        pages += 1;
        for (const row of page.transactions) {
          assert.equal(seen.includes(row.id), false, row.id);
          seen.push(row.id);
        }
        cursor = page.nextCursor;
        if (!inserted) {
          await insertTxn(h, { id: "p-newer", postedOn: "2026-05-20" });
          inserted = true;
        }
      } while (cursor);
      assert.equal(cursor, null);
      assert.equal(pages, 4);
      assert.equal(seen.length, 25);
      assert.equal(new Set(seen).size, 25);
      assert.deepEqual([...seen].sort(), [...ids].sort());
      assert.equal(seen.includes("p-newer"), false);
      const expected = ids
        .map((id, i) => ({
          id,
          postedOn: `2026-05-${String((i % 9) + 1).padStart(2, "0")}`,
        }))
        .sort(byKeyset)
        .map((row) => row.id);
      assert.deepEqual(seen, expected);
      assertNoWorkspaceLoad(h.queries());
    });

    it("AC2: each filter matches the in-app register, including combinations", async () => {
      for (const row of FILTER_ROWS) await insertTxn(h, row);
      const txns = FILTER_ROWS.map(asTxn);
      for (const spec of FILTER_CASES) {
        h.resetQueries();
        const window = { from: "2026-01-01", to: "2026-04-30", ...spec.query, limit: "50" };
        const page = await mustPage(h, window);
        const expected = txns
          .filter((txn) =>
            registerKeeps(txn, { from: "2026-01-01", to: "2026-04-30", ...spec.register }),
          )
          .sort(byKeyset);
        assert.deepEqual(
          page.transactions.map((row) => row.id),
          expected.map((row) => row.id),
          spec.name,
        );
        assert.equal(page.nextCursor, null, spec.name);
        assertNoWorkspaceLoad(h.queries());
      }
    });

    it("AC4: MCP list_transactions pages personId and cursor through nextCursor null", async () => {
      const tool = TOOLS.find((item) => item.name === "list_transactions");
      assert.ok(tool);
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const args: Record<string, unknown> = {
          personId: "ada",
          from: "2026-03-01",
          to: "2026-04-01",
          limit: 1,
        };
        if (cursor) args.cursor = cursor;
        const query = declaredQueryFromArgs(tool.inputSchema, args);
        h.resetQueries();
        const page = await pagePersonalTransactions(h.sql, USER, query);
        assert.equal(page.ok, true, JSON.stringify(page));
        if (!page.ok) throw new Error("mcp page");
        pages += 1;
        for (const row of page.transactions) {
          assert.equal(row.personId, "ada");
          assert.equal(seen.includes(row.id), false, row.id);
          seen.push(row.id);
        }
        cursor = page.nextCursor;
        assertNoWorkspaceLoad(h.queries());
      } while (cursor);
      assert.equal(cursor, null);
      assert.deepEqual(seen, ["f", "b", "a"]);
      assert.equal(pages, 3);
    });

    it("AC8: a no-cursor first page keeps the default limit, shape, and keyset order", async () => {
      for (let i = 0; i < 51; i += 1) {
        await insertTxn(h, {
          id: `d${String(i).padStart(2, "0")}`,
          postedOn: "2026-06-01",
        });
      }
      h.resetQueries();
      const page = await mustPage(h, { from: "2026-06-01", to: "2026-06-01" });
      assert.deepEqual(Object.keys(page).sort(), ["nextCursor", "ok", "transactions"]);
      assert.equal(page.transactions.length, 50);
      assert.equal(page.transactions[0]?.id, "d50");
      assert.equal(page.transactions[49]?.id, "d01");
      assert.equal(typeof page.nextCursor, "string");
      const ids = page.transactions.map((row) => row.id);
      assert.deepEqual(ids, [...ids].sort().reverse());
      assertNoWorkspaceLoad(h.queries());

      const window = await mustPage(h, { from: "2026-03-01", to: "2026-03-02", limit: "50" });
      assert.deepEqual(
        window.transactions.map((row) => row.id),
        ["b", "a", "c"],
      );
      assert.equal(window.nextCursor, null);
      assert.equal(
        window.transactions.every((row) => row.postedOn >= "2026-03-01" && row.postedOn <= "2026-03-02"),
        true,
      );
    });

    it("pages GET /jars?id= without loading workspace tables", async () => {
      await insertTxn(h, { id: "shop-2", postedOn: "2026-07-02", ledgerId: SHOP });
      await insertTxn(h, { id: "shop-1", postedOn: "2026-07-01", ledgerId: SHOP });
      h.resetQueries();
      const first = await pagePublicTransactions(
        h.sql,
        USER,
        params({ limit: "1", from: "2026-07-01", to: "2026-07-02" }),
        SHOP,
        "jars",
      );
      assert.equal(first.ok, true);
      if (!first.ok) return;
      assert.deepEqual(
        first.transactions.map((row) => row.id),
        ["shop-2"],
      );
      assert.equal(typeof first.nextCursor, "string");
      const second = await pagePublicTransactions(
        h.sql,
        USER,
        params({
          limit: "1",
          from: "2026-07-01",
          to: "2026-07-02",
          cursor: first.nextCursor ?? "",
        }),
        SHOP,
        "jars",
      );
      assert.equal(second.ok, true);
      if (!second.ok) return;
      assert.deepEqual(
        second.transactions.map((row) => row.id),
        ["shop-1"],
      );
      assert.equal(second.nextCursor, null);
      assertNoWorkspaceLoad(h.queries());
    });
  });
}

describe("F3a integration paging", () => {
  registerSuite("on PGLite", openPglite);

  const pgUrl = postgresUrl();
  registerSuite(
    "on Postgres",
    () => openPostgres(pgUrl),
    pgUrl ? false : "set DATABASE_URL to run the Postgres F3a integration suite",
  );
});
