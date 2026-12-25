import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import { createServer, type ViteDevServer } from "vite";

const root = path.resolve(import.meta.dirname, "../../..");
const USER = "mcp_ada";
const TOKEN = "hj_mcp_paging_test_token";
const HOME_KIND = "personal";

type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

type Txn = {
  id: string;
  postedOn: string;
  merchant: string;
  personId: string | null;
  tags: string[];
  source: string;
  accountId: string;
  categoryId: string | null;
};

type McpTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

describe("MCP transaction paging", () => {
  let vite: ViteDevServer;
  let handleMcp: (request: Request) => Promise<Response>;
  let sql: Sql;
  let homeId = "";
  const shopId = "b_mcp_ada_shop";

  before(async () => {
    process.env.PGLITE_DATA_DIR = await mkdtemp(path.join(tmpdir(), "honeyjar-mcp-paging-"));
    delete process.env.DATABASE_URL;
    vite = await createServer({
      root,
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "error",
    });
    const api = (await vite.ssrLoadModule("/src/lib/honey/public-api.server.ts")) as {
      handleMcp: (request: Request) => Promise<Response>;
    };
    const db = (await vite.ssrLoadModule("/src/lib/db.ts")) as { getSql: () => Promise<Sql> };
    handleMcp = api.handleMcp;
    sql = await db.getSql();

    const hash = createHash("sha256").update(TOKEN).digest("hex");
    await sql.query(
      `insert into api_keys (id, user_id, name, prefix, token_hash, scope)
       values ($1, $2, 'mcp-test', 'hj_mcp', $3, 'read')`,
      [`k_${randomBytes(4).toString("hex")}`, USER, hash],
    );

    const listed = await callTool("list_jars", {});
    const jars = listed.jars as { id: string; kind: string }[];
    const home = jars.find((jar) => jar.kind === HOME_KIND);
    assert.ok(home);
    homeId = home.id;

    await sql.query(
      `insert into ledgers (id, user_id, name, tax_form, activity, archived, sort, kind)
       values ($1, $2, 'Shop', 'C', '', false, 1, 'business')`,
      [shopId, USER],
    );

    const rows: Array<{
      id: string;
      postedOn: string;
      ledgerId: string;
      personId: string | null;
      tags: string;
      source: string;
      accountId: string;
      categoryId: string | null;
    }> = [
      {
        id: "mcp-h3",
        postedOn: "2026-08-03",
        ledgerId: homeId,
        personId: "ada",
        tags: '["rent","kids"]',
        source: "import",
        accountId: "checking",
        categoryId: "rent",
      },
      {
        id: "mcp-h2",
        postedOn: "2026-08-02",
        ledgerId: homeId,
        personId: "ada",
        tags: '["rent"]',
        source: "manual",
        accountId: "checking",
        categoryId: "rent",
      },
      {
        id: "mcp-h1",
        postedOn: "2026-08-01",
        ledgerId: homeId,
        personId: "ada",
        tags: "[]",
        source: "manual",
        accountId: "savings",
        categoryId: null,
      },
      {
        id: "mcp-other",
        postedOn: "2026-08-03",
        ledgerId: homeId,
        personId: "bea",
        tags: '["rent"]',
        source: "import",
        accountId: "checking",
        categoryId: "rent",
      },
      {
        id: "mcp-s2",
        postedOn: "2026-08-02",
        ledgerId: shopId,
        personId: "ada",
        tags: '["shop"]',
        source: "import",
        accountId: "shop-cash",
        categoryId: "supplies",
      },
      {
        id: "mcp-s1",
        postedOn: "2026-08-01",
        ledgerId: shopId,
        personId: "ada",
        tags: '["shop"]',
        source: "manual",
        accountId: "shop-cash",
        categoryId: "supplies",
      },
    ];

    for (const row of rows) {
      await sql.query(
        `insert into transactions (
          id, user_id, account_id, category_id, posted_on, amount_cents,
          merchant, memo, pending, tax_schedule, tax_line, reviewed, source, person_id, tags, ledger_id
        ) values ($1,$2,$3,$4,$5,-100,$1,'',false,'','',true,$6,$7,$8,$9)`,
        [
          row.id,
          USER,
          row.accountId,
          row.categoryId,
          row.postedOn,
          row.source,
          row.personId,
          row.tags,
          row.ledgerId,
        ],
      );
    }
  });

  after(async () => {
    await vite?.close();
  });

  async function mcp(method: string, params?: Record<string, unknown>): Promise<Response> {
    return handleMcp(
      new Request("http://honeyjar.test/api/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
    );
  }

  async function listTools(): Promise<McpTool[]> {
    const res = await mcp("tools/list");
    assert.equal(res.status, 200);
    const body = (await res.json()) as { result: { tools: McpTool[] } };
    return body.result.tools;
  }

  async function callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const res = await mcp("tools/call", { name, arguments: args });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      result: { content: Array<{ type: string; text: string }> };
    };
    return JSON.parse(body.result.content[0]?.text ?? "{}") as Record<string, unknown>;
  }

  it("returns draft 2020-12 schemas that declare paging and filter arguments", async () => {
    const tools = await listTools();
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    for (const tool of tools) {
      ajv.compile(tool.inputSchema);
      assert.equal(tool.inputSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
    }
    const transactions = tools.find((tool) => tool.name === "list_transactions");
    const jars = tools.find((tool) => tool.name === "list_jars");
    assert.ok(transactions && jars);
    const txProps = transactions.inputSchema.properties as Record<string, unknown>;
    const jarProps = jars.inputSchema.properties as Record<string, unknown>;
    for (const key of [
      "cursor",
      "limit",
      "from",
      "to",
      "accountId",
      "categoryId",
      "personId",
      "tag",
      "source",
    ]) {
      assert.equal(key in txProps, true, key);
      assert.equal(key in jarProps, true, key);
    }
    assert.equal("id" in jarProps, true);
    const validateTx = ajv.compile(transactions.inputSchema);
    assert.equal(validateTx({ personId: "ada", cursor: "abc", tag: ["rent"] }), true);
    assert.equal(validateTx({ tag: "rent" }), true);
  });

  it("pages list_transactions with personId and cursor through nextCursor null", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const args: Record<string, unknown> = {
        personId: "ada",
        from: "2026-08-01",
        to: "2026-08-03",
        limit: 1,
      };
      if (cursor) args.cursor = cursor;
      const page = (await callTool("list_transactions", args)) as {
        transactions: Txn[];
        nextCursor: string | null;
      };
      pages += 1;
      assert.equal(Array.isArray(page.transactions), true);
      assert.equal("nextCursor" in page, true);
      for (const row of page.transactions) {
        assert.equal(row.personId, "ada");
        seen.push(row.id);
      }
      cursor = page.nextCursor;
    } while (cursor);

    assert.equal(pages, 3);
    assert.deepEqual(seen, ["mcp-h3", "mcp-h2", "mcp-h1"]);
    assert.equal(cursor, null);
  });

  it("filters list_transactions by tag, source, categoryId, accountId, from, and to", async () => {
    const window = { from: "2026-08-01", to: "2026-08-03", limit: 50 };

    const single = (await callTool("list_transactions", { ...window, tag: "kids" })) as {
      transactions: Txn[];
      nextCursor: string | null;
    };
    assert.deepEqual(
      single.transactions.map((row) => row.id),
      ["mcp-h3"],
    );
    assert.equal(single.nextCursor, null);

    const repeated = (await callTool("list_transactions", {
      ...window,
      tag: ["rent", "kids"],
    })) as { transactions: Txn[] };
    assert.deepEqual(
      repeated.transactions.map((row) => row.id),
      ["mcp-h3"],
    );

    const blank = (await callTool("list_transactions", { ...window, tag: "   " })) as {
      transactions: Txn[];
    };
    assert.deepEqual(
      blank.transactions.map((row) => row.id),
      ["mcp-other", "mcp-h3", "mcp-h2", "mcp-h1"],
    );

    const imported = (await callTool("list_transactions", { ...window, source: "import" })) as {
      transactions: Txn[];
    };
    assert.deepEqual(
      imported.transactions.map((row) => row.id),
      ["mcp-other", "mcp-h3"],
    );

    const rent = (await callTool("list_transactions", { ...window, categoryId: "rent" })) as {
      transactions: Txn[];
    };
    assert.deepEqual(
      rent.transactions.map((row) => row.id),
      ["mcp-other", "mcp-h3", "mcp-h2"],
    );

    const savings = (await callTool("list_transactions", { ...window, accountId: "savings" })) as {
      transactions: Txn[];
    };
    assert.deepEqual(
      savings.transactions.map((row) => row.id),
      ["mcp-h1"],
    );

    const dated = (await callTool("list_transactions", {
      from: "2026-08-02",
      to: "2026-08-02",
      limit: 50,
    })) as { transactions: Txn[] };
    assert.deepEqual(
      dated.transactions.map((row) => row.id),
      ["mcp-h2"],
    );
  });

  it("pages list_jars with declared filters and returns nextCursor", async () => {
    const first = (await callTool("list_jars", {
      id: shopId,
      personId: "ada",
      tag: "shop",
      from: "2026-08-01",
      to: "2026-08-02",
      limit: 1,
    })) as {
      jars: Array<{ id: string; transactions?: Txn[]; nextCursor?: string | null }>;
    };
    const shop = first.jars.find((jar) => jar.id === shopId);
    assert.ok(shop);
    assert.deepEqual(
      shop.transactions?.map((row) => row.id),
      ["mcp-s2"],
    );
    assert.equal(typeof shop.nextCursor, "string");

    const second = (await callTool("list_jars", {
      id: shopId,
      personId: "ada",
      tag: ["shop"],
      from: "2026-08-01",
      to: "2026-08-02",
      limit: 1,
      cursor: shop.nextCursor,
    })) as {
      jars: Array<{ id: string; transactions?: Txn[]; nextCursor?: string | null }>;
    };
    const shop2 = second.jars.find((jar) => jar.id === shopId);
    assert.deepEqual(
      shop2?.transactions?.map((row) => row.id),
      ["mcp-s1"],
    );
    assert.equal(shop2?.nextCursor, null);

    const sourced = (await callTool("list_jars", {
      id: shopId,
      source: "import",
      categoryId: "supplies",
      accountId: "shop-cash",
      limit: 50,
    })) as {
      jars: Array<{ id: string; transactions?: Txn[]; nextCursor?: string | null }>;
    };
    const shopImport = sourced.jars.find((jar) => jar.id === shopId);
    assert.deepEqual(
      shopImport?.transactions?.map((row) => row.id),
      ["mcp-s2"],
    );
    assert.equal(shopImport?.nextCursor, null);
  });

  it("returns invalid_limit, cursor_mismatch, and invalid_filter from tools/call", async () => {
    const badLimit = await callTool("list_transactions", { limit: -1 });
    assert.deepEqual(badLimit, { error: "invalid_limit" });

    const jarLimit = await callTool("list_jars", { id: homeId, limit: 0 });
    assert.deepEqual(jarLimit, { error: "invalid_limit" });

    const badCursor = await callTool("list_transactions", { cursor: "not-a-cursor" });
    assert.deepEqual(badCursor, { error: "cursor_mismatch" });

    const none = await callTool("list_transactions", { categoryId: "none" });
    assert.deepEqual(none, { error: "invalid_filter" });

    const jarNone = await callTool("list_jars", { id: homeId, categoryId: "none" });
    assert.deepEqual(jarNone, { error: "invalid_filter" });

    const first = (await callTool("list_transactions", {
      personId: "ada",
      from: "2026-08-01",
      to: "2026-08-03",
      limit: 1,
    })) as { nextCursor: string | null };
    assert.equal(typeof first.nextCursor, "string");
    const mismatched = await callTool("list_transactions", {
      personId: "bea",
      from: "2026-08-01",
      to: "2026-08-03",
      limit: 1,
      cursor: first.nextCursor,
    });
    assert.deepEqual(mismatched, { error: "cursor_mismatch" });
  });

  it("forwards declared keys and ignores undeclared tags and merchant", async () => {
    const declared = (await callTool("list_transactions", {
      from: "2026-08-01",
      to: "2026-08-03",
      personId: "ada",
      tag: "rent",
      limit: 50,
    })) as { transactions: Txn[] };
    assert.deepEqual(
      declared.transactions.map((row) => row.id),
      ["mcp-h3", "mcp-h2"],
    );

    const undeclared = (await callTool("list_transactions", {
      from: "2026-08-01",
      to: "2026-08-03",
      tags: "kids",
      merchant: "mcp-h1",
      limit: 50,
    })) as { transactions: Txn[] };
    assert.deepEqual(
      undeclared.transactions.map((row) => row.id),
      ["mcp-other", "mcp-h3", "mcp-h2", "mcp-h1"],
    );
  });
});
