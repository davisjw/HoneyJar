import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createServer, type ViteDevServer } from "vite";

const root = path.resolve(import.meta.dirname, "../../..");
const USER = "f3a_ada";
const TOKEN = "hj_f3a_handler_test_token";

type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

type Txn = { id: string; postedOn: string; personId: string | null };

type PgliteLike = {
  query: (query: string, params?: unknown[], options?: unknown) => Promise<unknown>;
};

function loadWorkspaceQueries(queries: string[]): string[] {
  return queries.filter(
    (sql) =>
      /select \* from transactions\b/i.test(sql) && /order by posted_on desc, merchant/i.test(sql),
  );
}

describe("F3a handler paging on PGLite", () => {
  let vite: ViteDevServer;
  let handlePublicApi: (request: Request) => Promise<Response>;
  let handleMcp: (request: Request) => Promise<Response>;
  let sql: Sql;
  let homeId = "";
  const shopId = "b_f3a_ada_shop";
  const queries: string[] = [];

  before(async () => {
    process.env.PGLITE_DATA_DIR = await mkdtemp(path.join(tmpdir(), "honeyjar-f3a-handlers-"));
    delete process.env.DATABASE_URL;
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
    const db = (await vite.ssrLoadModule("/src/lib/db.ts")) as {
      getSql: () => Promise<Sql>;
      getPglite: () => Promise<PgliteLike>;
    };
    handlePublicApi = api.handlePublicApi;
    handleMcp = api.handleMcp;
    sql = await db.getSql();
    const pglite = await db.getPglite();
    const original = pglite.query.bind(pglite);
    pglite.query = async (query, params, options) => {
      queries.push(String(query));
      return original(query, params, options);
    };

    const hash = createHash("sha256").update(TOKEN).digest("hex");
    await sql.query(
      `insert into api_keys (id, user_id, name, prefix, token_hash, scope)
       values ($1, $2, 'f3a-test', 'hj_f3a', $3, 'read')`,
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
       values ($1, $2, 'Shop', 'C', '', false, 1, 'business')`,
      [shopId, USER],
    );

    for (const [id, postedOn, ledgerId, personId] of [
      ["h3", "2026-08-03", homeId, "ada"],
      ["h2", "2026-08-02", homeId, "ada"],
      ["h1", "2026-08-01", homeId, "ada"],
      ["hb", "2026-08-03", homeId, "bea"],
      ["s2", "2026-08-02", shopId, "ada"],
      ["s1", "2026-08-01", shopId, "ada"],
    ] as const) {
      await sql.query(
        `insert into transactions (
          id, user_id, account_id, category_id, posted_on, amount_cents,
          merchant, memo, pending, tax_schedule, tax_line, reviewed, source, person_id, tags, ledger_id
        ) values ($1,$2,'checking',null,$3,-100,$1,'',false,'','',true,'manual',$4,'[]',$5)`,
        [id, USER, postedOn, personId, ledgerId],
      );
    }
  });

  after(async () => {
    await vite?.close();
  });

  async function call(pathname: string): Promise<Response> {
    return handlePublicApi(
      new Request(`http://honeyjar.test${pathname}`, {
        headers: { authorization: `Bearer ${TOKEN}` },
      }),
    );
  }

  async function mcp(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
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
      ["hb", "h3", "h2", "h1"],
    );
    assert.equal(page.nextCursor, null);
    assert.equal(page.transactions.length <= 50, true);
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
    assert.deepEqual(seen, ["h3", "h2", "h1"]);
    assert.equal(cursor, null);
  });

  it("spies loadWorkspace off paged GET /transactions, GET /jars?id=, and MCP list tools", async () => {
    resetSpy();
    const tx = await call("/api/v1/transactions?limit=2");
    assert.equal(tx.status, 200);
    assertNoLoadWorkspace();

    resetSpy();
    const jars = await call(`/api/v1/jars?id=${shopId}&limit=1`);
    assert.equal(jars.status, 200);
    const jarBody = (await jars.json()) as {
      jars: Array<{ id: string; transactions?: Txn[]; nextCursor?: string | null }>;
    };
    const shop = jarBody.jars.find((jar) => jar.id === shopId);
    assert.deepEqual(
      shop?.transactions?.map((row) => row.id),
      ["s2"],
    );
    assert.equal(typeof shop?.nextCursor, "string");
    assertNoLoadWorkspace();

    resetSpy();
    await mcp("list_transactions", { limit: 2 });
    assertNoLoadWorkspace();

    resetSpy();
    const listed = (await mcp("list_jars", { id: shopId, limit: 1 })) as {
      jars: Array<{ id: string; nextCursor?: string | null }>;
    };
    assert.equal(typeof listed.jars.find((jar) => jar.id === shopId)?.nextCursor, "string");
    assertNoLoadWorkspace();

    resetSpy();
    const summary = await call("/api/v1/summary");
    assert.equal(summary.status, 200);
    assert.equal(loadWorkspaceQueries(queries).length > 0, true);
  });
});
