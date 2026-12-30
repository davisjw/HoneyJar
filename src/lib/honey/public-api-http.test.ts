import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createServer, type ViteDevServer } from "vite";

const root = path.resolve(import.meta.dirname, "../../..");
const USER = "http_ada";
const TOKEN = "hj_http_paging_test_token";
const HOME_KIND = "personal";

type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

type Txn = { id: string; postedOn: string; merchant: string };

describe("handlePublicApi transaction paging", () => {
  let vite: ViteDevServer;
  let handlePublicApi: (request: Request) => Promise<Response>;
  let sql: Sql;
  let homeId = "";
  const shopId = "b_http_ada_shop";

  before(async () => {
    process.env.PGLITE_DATA_DIR = await mkdtemp(path.join(tmpdir(), "honeyjar-http-paging-"));
    delete process.env.DATABASE_URL;
    vite = await createServer({
      root,
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "error",
    });
    const api = (await vite.ssrLoadModule("/src/lib/honey/public-api.server.ts")) as {
      handlePublicApi: (request: Request) => Promise<Response>;
    };
    const db = (await vite.ssrLoadModule("/src/lib/db.ts")) as { getSql: () => Promise<Sql> };
    handlePublicApi = api.handlePublicApi;
    sql = await db.getSql();

    const hash = createHash("sha256").update(TOKEN).digest("hex");
    await sql.query(
      `insert into api_keys (id, user_id, name, prefix, token_hash, scope)
       values ($1, $2, 'http-test', 'hj_http', $3, 'read')`,
      [`k_${randomBytes(4).toString("hex")}`, USER, hash],
    );

    const jars = await call("/api/v1/jars");
    assert.equal(jars.status, 200);
    const listed = (await jars.json()) as { jars: { id: string; kind: string }[] };
    const home = listed.jars.find((jar) => jar.kind === HOME_KIND);
    assert.ok(home);
    homeId = home.id;

    await sql.query(
      `insert into ledgers (id, user_id, name, tax_form, activity, archived, sort, kind)
       values ($1, $2, 'Shop', 'C', '', false, 1, 'business')`,
      [shopId, USER],
    );

    for (const [id, postedOn, ledgerId] of [
      ["http-h3", "2026-07-03", homeId],
      ["http-h2", "2026-07-02", homeId],
      ["http-h1", "2026-07-01", homeId],
      ["http-s2", "2026-07-02", shopId],
      ["http-s1", "2026-07-01", shopId],
    ] as const) {
      await sql.query(
        `insert into transactions (
          id, user_id, account_id, category_id, posted_on, amount_cents,
          merchant, memo, pending, tax_schedule, tax_line, reviewed, source, person_id, tags, ledger_id
        ) values ($1,$2,'checking',null,$3,-100,$1,'',false,'','',true,'manual',null,'[]',$4)`,
        [id, USER, postedOn, ledgerId],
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

  it("pages GET /transactions through nextCursor null with the public shape", async () => {
    const first = await call("/api/v1/transactions?from=2026-07-01&to=2026-07-03&limit=2");
    assert.equal(first.status, 200);
    const page1 = (await first.json()) as {
      transactions: Txn[];
      nextCursor: string | null;
    };
    assert.deepEqual(Object.keys(page1).sort(), ["nextCursor", "transactions"]);
    assert.deepEqual(
      page1.transactions.map((row) => row.id),
      ["http-h3", "http-h2"],
    );
    assert.equal(typeof page1.nextCursor, "string");

    const second = await call(
      `/api/v1/transactions?from=2026-07-01&to=2026-07-03&limit=2&cursor=${encodeURIComponent(page1.nextCursor ?? "")}`,
    );
    assert.equal(second.status, 200);
    const page2 = (await second.json()) as {
      transactions: Txn[];
      nextCursor: string | null;
    };
    assert.deepEqual(
      page2.transactions.map((row) => row.id),
      ["http-h1"],
    );
    assert.equal(page2.nextCursor, null);
  });

  it("pages GET /jars?id= and keeps the existing jar fields", async () => {
    const first = await call(`/api/v1/jars?id=${shopId}&from=2026-07-01&to=2026-07-02&limit=1`);
    assert.equal(first.status, 200);
    const body = (await first.json()) as {
      jars: Array<{
        id: string;
        name: string;
        kind: string;
        taxForm: string;
        activity: string;
        archived: boolean;
        accounts: unknown[];
        bills?: unknown[];
        transactions?: Txn[];
        nextCursor?: string | null;
      }>;
    };
    const shop = body.jars.find((jar) => jar.id === shopId);
    assert.ok(shop);
    for (const key of ["id", "name", "kind", "taxForm", "activity", "archived", "accounts"]) {
      assert.equal(key in shop, true, key);
    }
    assert.equal(Array.isArray(shop.bills), true);
    assert.deepEqual(
      shop.transactions?.map((row) => row.id),
      ["http-s2"],
    );
    assert.equal(typeof shop.nextCursor, "string");

    const second = await call(
      `/api/v1/jars?id=${shopId}&from=2026-07-01&to=2026-07-02&limit=1&cursor=${encodeURIComponent(shop.nextCursor ?? "")}`,
    );
    assert.equal(second.status, 200);
    const page2 = (await second.json()) as {
      jars: Array<{ id: string; transactions?: Txn[]; nextCursor?: string | null }>;
    };
    const shop2 = page2.jars.find((jar) => jar.id === shopId);
    assert.deepEqual(
      shop2?.transactions?.map((row) => row.id),
      ["http-s1"],
    );
    assert.equal(shop2?.nextCursor, null);
  });

  it("returns 400 invalid_limit, cursor_mismatch, and invalid_filter", async () => {
    const badLimit = await call("/api/v1/transactions?limit=-1");
    assert.equal(badLimit.status, 400);
    assert.deepEqual(await badLimit.json(), { error: "invalid_limit" });

    const jarLimit = await call(`/api/v1/jars?id=${homeId}&limit=-1`);
    assert.equal(jarLimit.status, 400);
    assert.deepEqual(await jarLimit.json(), { error: "invalid_limit" });

    const badCursor = await call("/api/v1/transactions?cursor=not-a-cursor");
    assert.equal(badCursor.status, 400);
    assert.deepEqual(await badCursor.json(), { error: "cursor_mismatch" });

    const none = await call("/api/v1/transactions?categoryId=none");
    assert.equal(none.status, 400);
    assert.deepEqual(await none.json(), { error: "invalid_filter" });

    const jarNone = await call(`/api/v1/jars?id=${homeId}&categoryId=none`);
    assert.equal(jarNone.status, 400);
    assert.deepEqual(await jarNone.json(), { error: "invalid_filter" });
  });

  it("returns 400 cursor_mismatch when a cursor is replayed across jars or endpoints", async () => {
    const homeJar = await call(`/api/v1/jars?id=${homeId}&from=2026-07-01&to=2026-07-03&limit=1`);
    const homeBody = (await homeJar.json()) as {
      jars: Array<{ id: string; nextCursor?: string | null }>;
    };
    const homeCursor = homeBody.jars.find((jar) => jar.id === homeId)?.nextCursor;
    assert.equal(typeof homeCursor, "string");

    const shopJar = await call(`/api/v1/jars?id=${shopId}&from=2026-07-01&to=2026-07-02&limit=1`);
    const shopBody = (await shopJar.json()) as {
      jars: Array<{ id: string; nextCursor?: string | null }>;
    };
    const shopCursor = shopBody.jars.find((jar) => jar.id === shopId)?.nextCursor;
    assert.equal(typeof shopCursor, "string");

    const tx = await call("/api/v1/transactions?from=2026-07-01&to=2026-07-03&limit=1");
    const txBody = (await tx.json()) as { nextCursor: string | null };
    assert.equal(typeof txBody.nextCursor, "string");

    const jarAtoB = await call(
      `/api/v1/jars?id=${shopId}&from=2026-07-01&to=2026-07-03&limit=1&cursor=${encodeURIComponent(homeCursor ?? "")}`,
    );
    assert.equal(jarAtoB.status, 400);
    assert.deepEqual(await jarAtoB.json(), { error: "cursor_mismatch" });

    const jarToTx = await call(
      `/api/v1/transactions?from=2026-07-01&to=2026-07-03&limit=1&cursor=${encodeURIComponent(homeCursor ?? "")}`,
    );
    assert.equal(jarToTx.status, 400);
    assert.deepEqual(await jarToTx.json(), { error: "cursor_mismatch" });

    const txToJar = await call(
      `/api/v1/jars?id=${homeId}&from=2026-07-01&to=2026-07-03&limit=1&cursor=${encodeURIComponent(txBody.nextCursor ?? "")}`,
    );
    assert.equal(txToJar.status, 400);
    assert.deepEqual(await txToJar.json(), { error: "cursor_mismatch" });

    const shopToHome = await call(
      `/api/v1/jars?id=${homeId}&from=2026-07-01&to=2026-07-02&limit=1&cursor=${encodeURIComponent(shopCursor ?? "")}`,
    );
    assert.equal(shopToHome.status, 400);
    assert.deepEqual(await shopToHome.json(), { error: "cursor_mismatch" });
  });
});
