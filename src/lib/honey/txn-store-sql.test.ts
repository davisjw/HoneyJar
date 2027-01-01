import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { parseTags } from "./calc.ts";
import type { Txn } from "./types.ts";
import { encodeTxnCursor } from "./txn-cursor.ts";
import {
  canonicalTransactionFilters,
  normalizeTransactionQuery,
  type TransactionQuery,
} from "./txn-query.ts";
import { memoryTransactionStore, type MemoryTxn } from "./txn-store.ts";
import { sqlTransactionStore, type TransactionSql } from "./txn-store-sql.ts";

/**
 * PGLite's default collation is C, so a missing COLLATE "C" would still look
 * right. The harness moves `transactions.id` to the unicode collation. C order
 * and unicode order disagree on this fixture, and a keyset predicate that
 * follows the column collation skips rows the C order still owes the caller.
 */
const UNICODE_ID = `alter table transactions alter column id type text collate "unicode"`;

const root = path.resolve(import.meta.dirname, "../../..");

type Harness = {
  query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  sql: TransactionSql;
  queries: () => string[];
  resetQueries: () => void;
  close: () => Promise<void>;
};

type Fixture = {
  id: string;
  userId: string;
  postedOn: string;
  tags: string;
  accountId?: string;
  categoryId?: string | null;
  personId?: string | null;
  source?: string;
  merchant?: string;
  amountCents?: number;
};

function mustQuery(input: Record<string, unknown>): TransactionQuery {
  const result = normalizeTransactionQuery(input);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw new Error("query");
  return result.query;
}

/** Register row, using the same blank-as-null rules as `mapTxn`. */
function asTxn(row: Fixture): Txn {
  return {
    id: row.id,
    accountId: row.accountId ?? "checking",
    categoryId: row.categoryId ? row.categoryId : null,
    postedOn: row.postedOn,
    amountCents: row.amountCents ?? -100,
    merchant: row.merchant ?? "",
    memo: "",
    pending: false,
    taxSchedule: "",
    taxLine: "",
    reviewed: true,
    source: row.source ?? "manual",
    personId: row.personId ? row.personId : null,
    tags: parseTags(row.tags),
    externalSource: "",
    externalId: "",
  };
}

function toMemory(row: Fixture): MemoryTxn {
  const txn = asTxn(row);
  return {
    userId: row.userId,
    id: txn.id,
    postedOn: txn.postedOn,
    accountId: txn.accountId,
    categoryId: txn.categoryId,
    personId: txn.personId,
    tags: txn.tags,
    source: txn.source,
  };
}

/**
 * In-app register (`TransactionsPage` in `money.tsx`). `categoryId: "none"` is
 * the screen's word for uncategorized. The screen has one tag and no source.
 */
function registerKeeps(
  txn: Txn,
  filters: {
    categoryId?: string;
    personId?: string;
    tag?: string;
    from?: string;
    to?: string;
    accountId?: string;
  },
): boolean {
  const categoryId = filters.categoryId ?? "";
  const who = filters.personId ?? "";
  const tag = filters.tag ?? "";
  if (categoryId === "none" && txn.categoryId) return false;
  if (categoryId && categoryId !== "none" && txn.categoryId !== categoryId) return false;
  if (filters.accountId && txn.accountId !== filters.accountId) return false;
  if (who === "household" && txn.personId) return false;
  if (who && who !== "household" && txn.personId !== who) return false;
  if (tag && !txn.tags.some((item) => item.toLowerCase() === tag.toLowerCase())) return false;
  if (filters.from && txn.postedOn < filters.from) return false;
  if (filters.to && txn.postedOn > filters.to) return false;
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

function assertPageSql(sql: string, keyset: boolean) {
  const compact = sql.replace(/\s+/g, " ");
  assert.match(compact, /from transactions\b/i);
  assert.doesNotMatch(
    compact,
    /from\s+(profiles|accounts|categories|bills|people|ledgers|documents)\b/i,
  );
  assert.match(compact, /user_id = \$1/);
  assert.match(compact, /order by posted_on desc, id collate "C" desc/i);
  assert.match(compact, /limit \$\d+/i);
  if (keyset) assert.match(compact, /id collate "C" < \$\d+ collate "C"/i);
  else assert.doesNotMatch(compact, /id collate "C" </i);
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
    query: (text, params) => run(text, params) as Promise<Record<string, unknown>[]>,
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
  await db.exec(UNICODE_ID);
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
    await client.query(UNICODE_ID);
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

async function insertTxn(h: Harness, row: Fixture) {
  await h.query(
    `insert into transactions (
      id, user_id, account_id, category_id, posted_on, amount_cents,
      merchant, memo, pending, tax_schedule, tax_line, reviewed, source, person_id, tags
    ) values ($1,$2,$3,$4,$5,$6,$7,'',$8,'','',$9,$10,$11,$12)`,
    [
      row.id,
      row.userId,
      row.accountId ?? "checking",
      row.categoryId ?? null,
      row.postedOn,
      row.amountCents ?? -100,
      row.merchant ?? "",
      false,
      true,
      row.source ?? "manual",
      row.personId ?? null,
      row.tags,
    ],
  );
}

const filterRows: Fixture[] = [
  {
    id: "b",
    userId: "ada",
    postedOn: "2026-03-02",
    tags: '["Trip","kids"]',
    categoryId: "groceries",
    personId: "ada",
    accountId: "checking",
    source: "manual",
    merchant: "Market",
    amountCents: -1250,
  },
  {
    id: "a",
    userId: "ada",
    postedOn: "2026-03-02",
    tags: '["Trip"]',
    categoryId: "groceries",
    personId: "ada",
    accountId: "savings",
    source: "manual",
    merchant: "Cafe",
    amountCents: -400,
  },
  {
    id: "c",
    userId: "ada",
    postedOn: "2026-03-01",
    tags: "kids",
    categoryId: null,
    personId: null,
    accountId: "checking",
    source: "manual",
  },
  {
    id: "blank",
    userId: "ada",
    postedOn: "2026-03-01",
    tags: "",
    categoryId: "",
    personId: "",
    accountId: "checking",
    source: "manual",
  },
  {
    id: "d",
    userId: "ada",
    postedOn: "2026-02-01",
    tags: "Rent,Kids",
    categoryId: "rent",
    personId: "bea",
    accountId: "checking",
    source: "import",
    merchant: "Landlord",
    amountCents: -90000,
  },
  {
    id: "e",
    userId: "ada",
    postedOn: "2026-02-15",
    tags: "[not-json",
    categoryId: "groceries",
    personId: "ada",
    accountId: "checking",
    source: "manual",
  },
  {
    id: "f",
    userId: "ada",
    postedOn: "2026-04-01",
    tags: "  Trip , kids ",
    categoryId: "groceries",
    personId: "ada",
    accountId: "checking",
    source: "api",
    merchant: "Ferry",
    amountCents: -6400,
  },
  {
    id: "g",
    userId: "ada",
    postedOn: "2026-01-15",
    tags: "[]",
    categoryId: "groceries",
    personId: "household",
    accountId: "cash",
    source: "manual",
  },
  {
    id: "other",
    userId: "bea",
    postedOn: "2026-03-02",
    tags: '["Trip","kids"]',
    categoryId: "groceries",
    personId: "ada",
    accountId: "checking",
    source: "manual",
  },
];

type FilterCase = {
  name: string;
  query: Record<string, unknown>;
  register?: {
    categoryId?: string;
    personId?: string;
    tag?: string;
    from?: string;
    to?: string;
    accountId?: string;
  };
  tags?: string[];
  source?: string;
  ids: string[];
};

const filterCases: FilterCase[] = [
  {
    name: "no filters",
    query: {},
    ids: ["f", "b", "a", "c", "blank", "e", "d", "g"],
  },
  {
    name: "from",
    query: { from: "2026-03-01" },
    register: { from: "2026-03-01" },
    ids: ["f", "b", "a", "c", "blank"],
  },
  {
    name: "to",
    query: { to: "2026-02-15" },
    register: { to: "2026-02-15" },
    ids: ["e", "d", "g"],
  },
  {
    name: "from and to",
    query: { from: "2026-03-01", to: "2026-03-02" },
    register: { from: "2026-03-01", to: "2026-03-02" },
    ids: ["b", "a", "c", "blank"],
  },
  {
    name: "account",
    query: { accountId: "savings" },
    register: { accountId: "savings" },
    ids: ["a"],
  },
  {
    name: "category",
    query: { categoryId: "groceries" },
    register: { categoryId: "groceries" },
    ids: ["f", "b", "a", "e", "g"],
  },
  {
    name: "uncategorized",
    query: { categoryId: "uncategorized" },
    register: { categoryId: "none" },
    ids: ["c", "blank"],
  },
  {
    name: "person",
    query: { personId: "bea" },
    register: { personId: "bea" },
    ids: ["d"],
  },
  {
    name: "household",
    query: { personId: "household" },
    register: { personId: "household" },
    ids: ["c", "blank"],
  },
  {
    name: "tag",
    query: { tag: "KIDS" },
    register: { tag: "KIDS" },
    ids: ["f", "b", "c", "d"],
  },
  {
    name: "repeatable tags",
    query: { tag: ["TRIP", "kids"] },
    tags: ["TRIP", "kids"],
    ids: ["f", "b"],
  },
  {
    name: "legacy comma tag",
    query: { tag: "rent" },
    register: { tag: "rent" },
    ids: ["d"],
  },
  {
    name: "legacy invalid json tag",
    query: { tag: "[not-json" },
    register: { tag: "[not-json" },
    ids: ["e"],
  },
  {
    name: "source",
    query: { source: "import" },
    source: "import",
    ids: ["d"],
  },
  {
    name: "source and tag",
    query: { source: "api", tag: "trip" },
    register: { tag: "trip" },
    source: "api",
    ids: ["f"],
  },
];

function expectedRows(spec: FilterCase): Txn[] {
  return filterRows
    .filter((row) => row.userId === "ada")
    .map(asTxn)
    .filter((txn) => {
      if (spec.tags) {
        if (!spec.tags.every((tag) => registerKeeps(txn, { tag }))) return false;
      } else if (spec.register && !registerKeeps(txn, spec.register)) return false;
      if (spec.source && txn.source !== spec.source) return false;
      return true;
    })
    .sort(byKeyset);
}

function registerSuite(label: string, open: () => Promise<Harness>, skip?: string | false) {
  describe(label, { skip: skip || false, concurrency: 1 }, () => {
    let h: Harness;

    before(async () => {
      h = await open();
    });

    after(async () => {
      await h?.close();
    });

    it("keeps each filter on the same rows as the register, in one SQL page", async () => {
      for (const row of filterRows) await insertTxn(h, row);
      const store = sqlTransactionStore(h.sql);
      const memory = memoryTransactionStore(filterRows.map(toMemory));
      for (const spec of filterCases) {
        h.resetQueries();
        const query = mustQuery({ ...spec.query, limit: 50 });
        const page = await store.page("ada", query);
        const expected = expectedRows(spec);
        assert.deepEqual(page.rows, expected, spec.name);
        assert.deepEqual(
          page.rows.map((row) => row.id),
          spec.ids,
          spec.name,
        );
        assert.equal(page.last, null, spec.name);
        assert.equal(h.queries().length, 1, spec.name);
        assertPageSql(h.queries()[0] ?? "", false);
        assert.doesNotMatch(h.queries()[0] ?? "", /o'hara|ada/);
        const mem = await memory.page("ada", query);
        assert.deepEqual(
          page.rows.map((row) => row.id),
          mem.rows.map((row) => row.id),
          spec.name,
        );
        assert.equal(
          page.rows.some((row) => row.id === "other"),
          false,
        );
      }
    });

    it("pages a filtered keyset without a second query or a repeated edge", async () => {
      const store = sqlTransactionStore(h.sql);
      h.resetQueries();
      const firstQuery = mustQuery({ tag: ["trip", "kids"], limit: 1 });
      const first = await store.page("ada", firstQuery);
      assert.deepEqual(
        first.rows.map((row) => row.id),
        ["f"],
      );
      assert.deepEqual(first.last, { postedOn: "2026-04-01", id: "f" });
      assert.equal(h.queries().length, 1);
      assertPageSql(h.queries()[0] ?? "", false);
      const token = encodeTxnCursor(first.last, canonicalTransactionFilters(firstQuery));
      h.resetQueries();
      const secondQuery = mustQuery({ tag: ["trip", "kids"], limit: 1, cursor: token });
      const second = await store.page("ada", secondQuery);
      assert.deepEqual(
        second.rows.map((row) => row.id),
        ["b"],
      );
      assert.equal(second.last, null);
      assert.equal(h.queries().length, 1);
      assertPageSql(h.queries()[0] ?? "", true);
    });

    it("does not call loadWorkspace while paging", async () => {
      const store = sqlTransactionStore(h.sql);
      h.resetQueries();
      const page = await store.page("ada", mustQuery({ tag: "trip", limit: 50 }));
      assert.equal(h.queries().length, 1);
      assertPageSql(h.queries()[0] ?? "", false);
      assert.deepEqual(
        page.rows.map((row) => row.id),
        ["f", "b", "a"],
      );
    });

    it("honors limit and leaves last null when the page is exact", async () => {
      const userId = "limit-user";
      for (let i = 0; i <= 50; i += 1) {
        const id = `n${String(i).padStart(2, "0")}`;
        await insertTxn(h, {
          id,
          userId,
          postedOn: "2026-06-01",
          tags: "[]",
        });
      }
      const store = sqlTransactionStore(h.sql);
      h.resetQueries();
      const first = await store.page(userId, mustQuery({}));
      assert.equal(first.rows.length, 50);
      assert.deepEqual(first.last, { postedOn: "2026-06-01", id: "n01" });
      assert.equal(first.rows[0]?.id, "n50");
      assert.equal(h.queries().length, 1);
      const token = encodeTxnCursor(first.last, canonicalTransactionFilters(mustQuery({})));
      const second = await store.page(userId, mustQuery({ cursor: token }));
      assert.deepEqual(
        second.rows.map((row) => row.id),
        ["n00"],
      );
      assert.equal(second.last, null);
      const exact = await store.page(userId, mustQuery({ limit: 1, accountId: "checking" }));
      assert.equal(exact.rows.length, 1);
      assert.ok(exact.last);
      const none = await store.page(userId, mustQuery({ accountId: "missing" }));
      assert.deepEqual(none.rows, []);
      assert.equal(none.last, null);
    });

    it("keeps older rows stable when a newer row is inserted mid-iteration", async () => {
      const userId = "race";
      const original = [
        { id: "rb", postedOn: "2026-04-02" },
        { id: "ra", postedOn: "2026-04-02" },
        { id: "rm", postedOn: "2026-04-01" },
        { id: "rd", postedOn: "2026-03-01" },
      ];
      for (const row of original) {
        await insertTxn(h, { ...row, userId, tags: "[]" });
      }
      const store = sqlTransactionStore(h.sql);
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let step = 0; step < 6; step += 1) {
        h.resetQueries();
        const query = mustQuery({ limit: 2, ...(cursor ? { cursor } : {}) });
        const page = await store.page(userId, query);
        assert.equal(h.queries().length, 1);
        assertPageSql(h.queries()[0] ?? "", Boolean(cursor));
        for (const row of page.rows) {
          assert.equal(seen.includes(row.id), false, row.id);
          seen.push(row.id);
        }
        if (!cursor) {
          await insertTxn(h, {
            id: "rz",
            userId,
            postedOn: "2026-05-01",
            tags: "[]",
          });
          await insertTxn(h, {
            id: "rc",
            userId,
            postedOn: "2026-04-02",
            tags: "[]",
          });
        }
        if (!page.last) break;
        cursor = encodeTxnCursor(page.last, canonicalTransactionFilters(query));
      }
      assert.deepEqual(seen, ["rb", "ra", "rm", "rd"]);
      const fresh = await store.page(userId, mustQuery({ limit: 50 }));
      assert.deepEqual(
        fresh.rows.map((row) => row.id),
        ["rz", "rc", "rb", "ra", "rm", "rd"],
      );
    });

    it('tie-breaks id with COLLATE "C" under a unicode column collation', async () => {
      const userId = "collate";
      for (const id of ["xb", "xa", "x_", "xZ", "xA"]) {
        await insertTxn(h, { id, userId, postedOn: "2026-03-02", tags: "[]" });
      }
      const store = sqlTransactionStore(h.sql);
      const page = await store.page(userId, mustQuery({ limit: 50 }));
      assert.deepEqual(
        page.rows.map((row) => row.id),
        ["xb", "xa", "x_", "xZ", "xA"],
      );
      const unicode = await h.query(
        `select id from transactions where user_id = $1 order by posted_on desc, id collate "unicode" desc`,
        [userId],
      );
      assert.notDeepEqual(
        page.rows.map((row) => row.id),
        unicode.map((row) => row.id),
      );
      h.resetQueries();
      const first = await store.page(userId, mustQuery({ limit: 2 }));
      assert.deepEqual(
        first.rows.map((row) => row.id),
        ["xb", "xa"],
      );
      const token = encodeTxnCursor(
        first.last ?? { postedOn: "", id: "" },
        canonicalTransactionFilters(mustQuery({ limit: 2 })),
      );
      const second = await store.page(userId, mustQuery({ limit: 2, cursor: token }));
      assert.deepEqual(
        second.rows.map((row) => row.id),
        ["x_", "xZ"],
      );
      const third = await store.page(
        userId,
        mustQuery({
          limit: 2,
          cursor: encodeTxnCursor(
            second.last ?? { postedOn: "", id: "" },
            canonicalTransactionFilters(mustQuery({})),
          ),
        }),
      );
      assert.deepEqual(
        third.rows.map((row) => row.id),
        ["xA"],
      );
      assert.equal(third.last, null);
      assert.match(h.queries().at(-1) ?? "", /id collate "C" < \$\d+ collate "C"/i);
    });

    it("parameters a user id that contains a quote", async () => {
      const userId = "o'hara";
      await insertTxn(h, {
        id: "q1",
        userId,
        postedOn: "2026-03-02",
        tags: "food,rent",
        merchant: "Market",
        amountCents: -50,
      });
      const store = sqlTransactionStore(h.sql);
      h.resetQueries();
      const page = await store.page(userId, mustQuery({ tag: ["FOOD", "RENT"], limit: 50 }));
      assert.equal(h.queries().length, 1);
      assert.doesNotMatch(h.queries()[0] ?? "", /o'hara/);
      assert.equal(page.rows.length, 1);
      assert.equal(page.rows[0]?.id, "q1");
      assert.deepEqual(page.rows[0]?.tags, ["food", "rent"]);
      assert.equal(page.rows[0]?.merchant, "Market");
      assert.equal(page.rows[0]?.amountCents, -50);
    });
  });
}

describe("sql transaction store", () => {
  it("does not load the workspace or wire HTTP or MCP", () => {
    const source = readFileSync(new URL("./txn-store-sql.ts", import.meta.url), "utf8");
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.match(code, /collate "C"/);
    assert.doesNotMatch(
      code,
      /loadWorkspace|data\.server|public-api|mcp-tools|handlePublicApi|handleMcp/,
    );
    const api = readFileSync(new URL("./public-api.server.ts", import.meta.url), "utf8");
    assert.match(api, /pagePersonalTransactions/);
    assert.doesNotMatch(api, /from transactions|select \* from transactions/i);
    const mcp = readFileSync(new URL("./mcp-tools.ts", import.meta.url), "utf8");
    assert.doesNotMatch(mcp, /txn-store-sql|sqlTransactionStore/);
    const route = readFileSync(new URL("../../routes/api/v1/$.ts", import.meta.url), "utf8");
    assert.doesNotMatch(route, /txn-store-sql|sqlTransactionStore/);
  });

  it("rejects limits outside 1–200 through the shared normalizer", () => {
    assert.equal(mustQuery({}).limit, 50);
    assert.equal(mustQuery({ limit: "50" }).limit, 50);
    assert.equal(mustQuery({ limit: 1 }).limit, 1);
    assert.equal(mustQuery({ limit: 200 }).limit, 200);
    for (const limit of [0, 201, -1, 1.5, "201", "0", "nope"]) {
      const result = normalizeTransactionQuery({ limit });
      assert.deepEqual(result, { ok: false, status: 400, error: "invalid_limit" });
    }
  });

  registerSuite("on PGLite", openPglite);

  const pgUrl =
    process.env.HONEYJAR_MIGRATION_DATABASE_URL || process.env.HONEYJAR_TEST_DATABASE_URL;
  registerSuite(
    "on Postgres",
    () => openPostgres(pgUrl ?? ""),
    pgUrl ? false : "set HONEYJAR_MIGRATION_DATABASE_URL to run the Postgres transaction store",
  );
});
