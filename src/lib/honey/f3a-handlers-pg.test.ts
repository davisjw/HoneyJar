import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { createServer, type ViteDevServer } from "vite";
import { pendingMigrations } from "../../../scripts/migration-plan.mjs";

const root = path.resolve(import.meta.dirname, "../../..");
const USER = "f3a_pg_ada";
const TOKEN = "hj_f3a_pg_handler_test_token";

type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

type Txn = { id: string; postedOn: string; personId: string | null };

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

function loadWorkspaceQueries(queries: string[]): string[] {
  return queries.filter(
    (sql) =>
      /select \* from transactions\b/i.test(sql) && /order by posted_on desc, merchant/i.test(sql),
  );
}

async function migratePostgres(databaseUrl: string) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(
      "create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const dir = path.join(root, "migrations");
    const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
    const done = await client.query<{ name: string }>("select name from _migrations");
    const pending = pendingMigrations(
      names,
      done.rows.map((row) => row.name),
    );
    for (const file of pending) {
      const sql = await readFile(path.join(dir, file.name), "utf8");
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("insert into _migrations (name) values ($1)", [file.name]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}

const pgUrl = postgresUrl();

describe(
  "F3a handler paging on Postgres",
  { skip: pgUrl ? false : "set DATABASE_URL to run the Postgres F3a handler suite" },
  () => {
    let vite: ViteDevServer;
    let handlePublicApi: (request: Request) => Promise<Response>;
    let handleMcp: (request: Request) => Promise<Response>;
    let sql: Sql;
    let homeId = "";
    const shopId = "b_f3a_pg_ada_shop";
    const queries: string[] = [];
    let restorePool: (() => void) | undefined;

    before(async () => {
      process.env.DATABASE_URL = pgUrl;
      await migratePostgres(pgUrl);
      const poolProto = pg.Pool.prototype as unknown as {
        query: (...args: unknown[]) => Promise<unknown>;
      };
      const original = poolProto.query;
      poolProto.query = function patched(this: unknown, ...args: unknown[]) {
        const first = args[0];
        const text =
          typeof first === "string"
            ? first
            : first && typeof first === "object" && "text" in first
              ? String((first as { text: unknown }).text)
              : "";
        if (text) queries.push(text);
        return original.apply(this, args);
      };
      restorePool = () => {
        poolProto.query = original;
      };

      vite = await createServer({
        root,
        server: { middlewareMode: true },
        appType: "custom",
        logLevel: "error",
      });
      const api = (await vite.ssrLoadModule("/src/lib/honey/public-api.server.ts")) as {
        handlePublicApi: (request: Request) => Promise<Response>;
        handleMcp: (request: Request) => Promise<Response>;
      };
      const db = (await vite.ssrLoadModule("/src/lib/db.ts")) as { getSql: () => Promise<Sql> };
      handlePublicApi = api.handlePublicApi;
      handleMcp = api.handleMcp;
      sql = await db.getSql();

      const hash = createHash("sha256").update(TOKEN).digest("hex");
      await sql.query(`delete from api_keys where user_id = $1`, [USER]);
      await sql.query(`delete from transactions where user_id = $1`, [USER]);
      await sql.query(
        `insert into api_keys (id, user_id, name, prefix, token_hash, scope)
         values ($1, $2, 'f3a-pg-test', 'hj_f3a', $3, 'read')`,
        [`k_${randomBytes(4).toString("hex")}`, USER, hash],
      );

      const listed = await call("/api/v1/jars");
      assert.equal(listed.status, 200);
      const body = (await listed.json()) as { jars: { id: string; kind: string }[] };
      const home = body.jars.find((jar) => jar.kind === "personal");
      assert.ok(home);
      homeId = home.id;

      await sql.query(
        `insert into ledgers (id, user_id, name, tax_form, activity, archived, sort, kind)
         values ($1, $2, 'Shop', 'C', '', false, 1, 'business')
         on conflict (id) do nothing`,
        [shopId, USER],
      );

      for (const [id, postedOn, ledgerId, personId] of [
        ["pg-h3", "2026-08-03", homeId, "ada"],
        ["pg-h2", "2026-08-02", homeId, "ada"],
        ["pg-h1", "2026-08-01", homeId, "ada"],
        ["pg-hb", "2026-08-03", homeId, "bea"],
        ["pg-s2", "2026-08-02", shopId, "ada"],
        ["pg-s1", "2026-08-01", shopId, "ada"],
      ] as const) {
        await sql.query(
          `insert into transactions (
            id, user_id, account_id, category_id, posted_on, amount_cents,
            merchant, memo, pending, tax_schedule, tax_line, reviewed, source, person_id, tags, ledger_id
          ) values ($1,$2,'checking',null,$3,-100,$1,'',false,'','',true,'manual',$4,'[]',$5)
          on conflict (id) do nothing`,
          [id, USER, postedOn, personId, ledgerId],
        );
      }
    });

    after(async () => {
      restorePool?.();
      await vite?.close();
    });

    async function call(pathname: string): Promise<Response> {
      return handlePublicApi(
        new Request(`http://honeyjar.test${pathname}`, {
          headers: { authorization: `Bearer ${TOKEN}` },
        }),
      );
    }

    async function mcp(
      name: string,
      args: Record<string, unknown>,
    ): Promise<Record<string, unknown>> {
      const res = await handleMcp(
        new Request("http://honeyjar.test/api/mcp", {
          method: "POST",
          headers: {
            authorization: `Bearer ${TOKEN}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name, arguments: args },
          }),
        }),
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as { result: { content: Array<{ text: string }> } };
      return JSON.parse(body.result.content[0]?.text ?? "{}") as Record<string, unknown>;
    }

    function resetSpy() {
      queries.length = 0;
    }

    function assertNoLoadWorkspace() {
      assert.deepEqual(loadWorkspaceQueries(queries), []);
      assert.equal(
        queries.some((sqlText) => /select \* from profiles\b/i.test(sqlText)),
        false,
      );
    }

    it("AC8: GET /transactions without a cursor uses the default limit and keyset order", async () => {
      resetSpy();
      const res = await call("/api/v1/transactions?from=2026-08-01&to=2026-08-03");
      assert.equal(res.status, 200);
      const page = (await res.json()) as { transactions: Txn[]; nextCursor: string | null };
      assert.deepEqual(Object.keys(page).sort(), ["nextCursor", "transactions"]);
      assert.deepEqual(
        page.transactions.map((row) => row.id),
        ["pg-hb", "pg-h3", "pg-h2", "pg-h1"],
      );
      assert.equal(page.nextCursor, null);
      assertNoLoadWorkspace();
    });

    it("AC4: MCP list_transactions pages personId and cursor through nextCursor null", async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        resetSpy();
        const args: Record<string, unknown> = {
          personId: "ada",
          from: "2026-08-01",
          to: "2026-08-03",
          limit: 1,
        };
        if (cursor) args.cursor = cursor;
        const page = (await mcp("list_transactions", args)) as {
          transactions: Txn[];
          nextCursor: string | null;
        };
        for (const row of page.transactions) {
          assert.equal(row.personId, "ada");
          seen.push(row.id);
        }
        cursor = page.nextCursor;
        assertNoLoadWorkspace();
      } while (cursor);
      assert.deepEqual(seen, ["pg-h3", "pg-h2", "pg-h1"]);
    });

    it("spies loadWorkspace off paged GET /transactions, GET /jars?id=, and MCP list tools", async () => {
      resetSpy();
      const tx = await call("/api/v1/transactions?limit=2");
      assert.equal(tx.status, 200);
      assertNoLoadWorkspace();

      resetSpy();
      const jars = await call(`/api/v1/jars?id=${shopId}&limit=1`);
      assert.equal(jars.status, 200);
      assertNoLoadWorkspace();

      resetSpy();
      await mcp("list_transactions", { limit: 2 });
      assertNoLoadWorkspace();

      resetSpy();
      await mcp("list_jars", { id: shopId, limit: 1 });
      assertNoLoadWorkspace();
    });
  },
);
