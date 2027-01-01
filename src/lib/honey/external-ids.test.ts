import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createServer, type ViteDevServer } from "vite";
import { parseStatement } from "./calc.ts";
import { sqlTransactionStore, type TransactionSql } from "./txn-store-sql.ts";
import { normalizeTransactionQuery } from "./txn-query.ts";
import type { Txn, Workspace } from "./types.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const USER = "ext_ada";
const READ_TOKEN = "hj_ext_read_token";
const WRITE_TOKEN = "hj_ext_write_token";

type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

const ofx = `OFXHEADER:100
DATA:OFXSGML
<OFX>
<STMTTRN>
<DTPOSTED>20261001
<TRNAMT>-12.40
<FITID>fit-abc
<NAME>Blue Bottle
</STMTTRN>
</OFX>`;

describe("import row external ids", () => {
  it("keeps OFX externalSource and FITID on parseStatement rows", () => {
    const rows = parseStatement(ofx);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.externalSource, "ofx");
    assert.equal(rows[0]?.externalId, "fit-abc");
  });
});

describe("SQL store external id mapping", () => {
  let db: PGlite;
  let sql: TransactionSql;

  before(async () => {
    db = new PGlite();
    await db.waitReady;
    const dir = path.join(root, "migrations");
    const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
    for (const name of names) await db.exec(await readFile(path.join(dir, name), "utf8"));
    sql = {
      async query<T>(text: string, params?: unknown[]) {
        const result = await db.query(text, params ?? []);
        return result.rows as T[];
      },
    };
    await db.query(
      `insert into transactions (
        id, user_id, account_id, category_id, posted_on, amount_cents,
        merchant, memo, pending, tax_schedule, tax_line, reviewed, source, person_id, tags, ledger_id,
        external_source, external_id
      ) values
        ('ext-pop', 'ada', 'checking', null, '2026-07-02', -100, 'Bank', '', false, '', '', true, 'import', null, '[]', 'home', 'ofx', 'fit-99'),
        ('ext-blank', 'ada', 'checking', null, '2026-07-01', -200, 'Cash', '', false, '', '', true, 'manual', null, '[]', 'home', '', '')`,
    );
  });

  after(async () => {
    await db?.close();
  });

  it("maps populated and blank external columns onto Txn", async () => {
    const parsed = normalizeTransactionQuery({ limit: 10 });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) throw new Error("query");
    const page = await sqlTransactionStore(sql).page("ada", parsed.query);
    const populated = page.rows.find((row) => row.id === "ext-pop");
    const blank = page.rows.find((row) => row.id === "ext-blank");
    assert.ok(populated && blank);
    assert.equal(populated.externalSource, "ofx");
    assert.equal(populated.externalId, "fit-99");
    assert.equal(blank.externalSource, "");
    assert.equal(blank.externalId, "");
  });
});

describe("workspace, API, and MCP external ids", () => {
  let vite: ViteDevServer;
  let handlePublicApi: (request: Request) => Promise<Response>;
  let handleMcp: (request: Request) => Promise<Response>;
  let loadWorkspace: (userId: string) => Promise<Workspace>;
  let sql: Sql;
  let homeId = "";
  let accountId = "";

  before(async () => {
    process.env.PGLITE_DATA_DIR = await mkdtemp(path.join(tmpdir(), "honeyjar-external-ids-"));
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
    const data = (await vite.ssrLoadModule("/src/lib/honey/data.server.ts")) as {
      loadWorkspace: (userId: string) => Promise<Workspace>;
    };
    const db = (await vite.ssrLoadModule("/src/lib/db.ts")) as { getSql: () => Promise<Sql> };
    handlePublicApi = api.handlePublicApi;
    handleMcp = api.handleMcp;
    loadWorkspace = data.loadWorkspace;
    sql = await db.getSql();

    await insertKey(READ_TOKEN, "read");
    await insertKey(WRITE_TOKEN, "write");

    const jars = await call("/api/v1/jars", READ_TOKEN);
    assert.equal(jars.status, 200);
    const listed = (await jars.json()) as { jars: { id: string; kind: string }[] };
    const home = listed.jars.find((jar) => jar.kind === "personal");
    assert.ok(home);
    homeId = home.id;
    accountId = "ext_checking";
    await sql.query(
      `insert into accounts (
        id, user_id, name, institution, kind, mask, balance_cents, connected, archived, custom_json, ledger_id
      ) values ($1,$2,'Everyday checking','','checking','4418',0,false,false,'[]',$3)`,
      [accountId, USER, homeId],
    );

    await sql.query(
      `insert into transactions (
        id, user_id, account_id, category_id, posted_on, amount_cents,
        merchant, memo, pending, tax_schedule, tax_line, reviewed, source, person_id, tags, ledger_id,
        external_source, external_id
      ) values
        ($1,$2,$3,null,'2026-08-02',-150,'Imported shop','',false,'','',true,'import',null,'[]',$4,'ofx','fit-live'),
        ($5,$2,$3,null,'2026-08-01',-250,'Typed shop','',false,'','',true,'manual',null,'[]',$4,'','')`,
      ["ext-live-pop", USER, accountId, homeId, "ext-live-blank"],
    );
  });

  after(async () => {
    await vite?.close();
  });

  async function insertKey(token: string, scope: "read" | "write") {
    const hash = createHash("sha256").update(token).digest("hex");
    await sql.query(
      `insert into api_keys (id, user_id, name, prefix, token_hash, scope)
       values ($1, $2, $3, $4, $5, $6)`,
      [`k_${randomBytes(4).toString("hex")}`, USER, `ext-${scope}`, "hj_ext", hash, scope],
    );
  }

  async function call(pathname: string, token: string, init?: RequestInit): Promise<Response> {
    return handlePublicApi(
      new Request(`http://honeyjar.test${pathname}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
      }),
    );
  }

  async function mcp(token: string, name: string, args: Record<string, unknown> = {}) {
    const response = await handleMcp(
      new Request("http://honeyjar.test/api/mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      }),
    );
    assert.equal(response.status, 200);
    const payload = (await response.json()) as {
      result?: { content?: { text?: string }[] };
    };
    return JSON.parse(payload.result?.content?.[0]?.text ?? "null") as Record<string, unknown>;
  }

  function assertMapped(row: Txn | undefined, source: string, id: string) {
    assert.ok(row);
    assert.equal(row.externalSource, source);
    assert.equal(row.externalId, id);
  }

  it("maps populated and blank columns on workspace load", async () => {
    const ws = await loadWorkspace(USER);
    assertMapped(
      ws.transactions.find((row) => row.id === "ext-live-pop"),
      "ofx",
      "fit-live",
    );
    assertMapped(
      ws.transactions.find((row) => row.id === "ext-live-blank"),
      "",
      "",
    );
    const jarTxn = ws.ledgers
      .find((book) => book.id === homeId)
      ?.transactions.find((row) => row.id === "ext-live-pop");
    assertMapped(jarTxn, "ofx", "fit-live");
  });

  it("exposes both fields on GET /transactions and GET /jars?id=", async () => {
    const listed = await call("/api/v1/transactions?from=2026-08-01&to=2026-08-02&limit=10", READ_TOKEN);
    assert.equal(listed.status, 200);
    const body = (await listed.json()) as { transactions: Txn[] };
    assertMapped(
      body.transactions.find((row) => row.id === "ext-live-pop"),
      "ofx",
      "fit-live",
    );
    assertMapped(
      body.transactions.find((row) => row.id === "ext-live-blank"),
      "",
      "",
    );

    const jars = await call(`/api/v1/jars?id=${homeId}&from=2026-08-01&to=2026-08-02&limit=10`, READ_TOKEN);
    assert.equal(jars.status, 200);
    const jarBody = (await jars.json()) as { jars: Array<{ id: string; transactions?: Txn[] }> };
    const home = jarBody.jars.find((jar) => jar.id === homeId);
    assertMapped(
      home?.transactions?.find((row) => row.id === "ext-live-pop"),
      "ofx",
      "fit-live",
    );
    assertMapped(
      home?.transactions?.find((row) => row.id === "ext-live-blank"),
      "",
      "",
    );
  });

  it("exposes both fields on MCP list_transactions and list_jars", async () => {
    const listed = (await mcp(READ_TOKEN, "list_transactions", {
      from: "2026-08-01",
      to: "2026-08-02",
      limit: 10,
    })) as { transactions: Txn[] };
    assertMapped(
      listed.transactions.find((row) => row.id === "ext-live-pop"),
      "ofx",
      "fit-live",
    );

    const jars = (await mcp(READ_TOKEN, "list_jars", {
      id: homeId,
      from: "2026-08-01",
      to: "2026-08-02",
      limit: 10,
    })) as { jars: Array<{ id: string; transactions?: Txn[] }> };
    const home = jars.jars.find((jar) => jar.id === homeId);
    assertMapped(
      home?.transactions?.find((row) => row.id === "ext-live-pop"),
      "ofx",
      "fit-live",
    );
  });

  it("does not persist external ids from POST /transactions", async () => {
    const created = await call("/api/v1/transactions", WRITE_TOKEN, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        accountId,
        merchant: "API write",
        amountCents: -333,
        postedOn: "2026-08-03",
        externalSource: "ofx",
        externalId: "should-not-stick",
      }),
    });
    assert.equal(created.status, 200);
    const rows = await sql.query<{ merchant: string; external_source: string; external_id: string }>(
      `select merchant, external_source, external_id from transactions
       where user_id = $1 and merchant = $2`,
      [USER, "API write"],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.external_source, "");
    assert.equal(rows[0]?.external_id, "");
  });

  it("does not persist external ids from MCP add_transaction", async () => {
    const payload = await mcp(WRITE_TOKEN, "add_transaction", {
      accountId,
      merchant: "MCP write",
      amountCents: -444,
      postedOn: "2026-08-04",
      externalSource: "ofx",
      externalId: "mcp-should-not-stick",
    });
    assert.equal(payload.ok, true);
    const rows = await sql.query<{ merchant: string; external_source: string; external_id: string }>(
      `select merchant, external_source, external_id from transactions
       where user_id = $1 and merchant = $2`,
      [USER, "MCP write"],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.external_source, "");
    assert.equal(rows[0]?.external_id, "");
  });
});
