import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { createServer, type ViteDevServer } from "vite";
import type { Action, ActionResult, Workspace } from "./types.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const USER = "imp_ada";
const CHECKING = "imp_checking";
const SAVINGS = "imp_savings";

type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

type Engine = {
  query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
};

async function migrationSql(): Promise<string[]> {
  const dir = path.join(root, "migrations");
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  const files = [];
  for (const name of names) files.push(await readFile(path.join(dir, name), "utf8"));
  return files;
}

async function openPglite(): Promise<Engine> {
  const db = new PGlite();
  await db.waitReady;
  for (const sql of await migrationSql()) await db.exec(sql);
  return {
    async query(text, params) {
      const result = await db.query(text, params ?? []);
      return result.rows as Record<string, unknown>[];
    },
    close: () => db.close(),
  };
}

async function openPostgres(databaseUrl: string): Promise<Engine> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  let started = false;
  try {
    await client.query("begin");
    started = true;
    for (const sql of await migrationSql()) await client.query(sql);
    return {
      async query(text, params) {
        const result = await client.query(text, params ?? []);
        return result.rows as Record<string, unknown>[];
      },
      async close() {
        await client.query("rollback");
        await client.end();
      },
    };
  } catch (error) {
    if (started) await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
    throw error;
  }
}

async function assertConflictSkip(engine: Engine) {
  await engine.query(
    `insert into transactions (
      id, user_id, account_id, posted_on, amount_cents, merchant, external_source, external_id
    ) values ('keep', 'ada', 'checking', '2026-10-01', -100, 'Kept', 'ofx', 'fit-1')`,
  );
  const skipped = await engine.query(
    `insert into transactions (
      id, user_id, account_id, posted_on, amount_cents, merchant, external_source, external_id
    ) values ('dup', 'ada', 'checking', '2026-10-02', -200, 'Dup', 'ofx', 'fit-1')
    on conflict (user_id, account_id, external_source, external_id) where external_id <> '' do nothing
    returning id`,
  );
  assert.equal(skipped.length, 0);
  const kept = await engine.query(
    `insert into transactions (
      id, user_id, account_id, posted_on, amount_cents, merchant, external_source, external_id
    ) values ('next', 'ada', 'checking', '2026-10-03', -300, 'Next', 'ofx', 'fit-2')
    on conflict (user_id, account_id, external_source, external_id) where external_id <> '' do nothing
    returning id`,
  );
  assert.equal(kept[0]?.id, "next");
  const csv = await engine.query(
    `insert into transactions (
      id, user_id, account_id, posted_on, amount_cents, merchant, external_source, external_id
    ) values
      ('csv-a', 'ada', 'checking', '2026-10-04', -10, 'Cash', '', ''),
      ('csv-b', 'ada', 'checking', '2026-10-04', -10, 'Cash', '', '')
    returning id`,
  );
  assert.equal(csv.length, 2);
  const rows = await engine.query(`select id from transactions where user_id = 'ada' order by id`);
  assert.deepEqual(
    rows.map((row) => row.id),
    ["csv-a", "csv-b", "keep", "next"],
  );
}

describe("external id unique-index skip", () => {
  it("skips a conflicting FITID on PGLite and keeps the rest of the batch", async () => {
    const engine = await openPglite();
    try {
      await assertConflictSkip(engine);
    } finally {
      await engine.close();
    }
  });

  const pgUrl = process.env.DATABASE_URL?.trim();
  it(
    "skips a conflicting FITID on Postgres and keeps the rest of the batch",
    { skip: pgUrl ? false : "set DATABASE_URL to run the Postgres unique-index skip" },
    async () => {
      const engine = await openPostgres(pgUrl ?? "");
      try {
        await assertConflictSkip(engine);
      } finally {
        await engine.close();
      }
    },
  );
});

describe("txn.import external ids", () => {
  let vite: ViteDevServer;
  let applyAction: (userId: string, action: Action) => Promise<ActionResult>;
  let loadWorkspace: (userId: string) => Promise<Workspace>;
  let sql: Sql;
  let homeId = "";

  before(async () => {
    process.env.PGLITE_DATA_DIR = await mkdtemp(path.join(tmpdir(), "honeyjar-txn-import-ids-"));
    delete process.env.DATABASE_URL;
    vite = await createServer({
      root,
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "error",
    });
    const data = (await vite.ssrLoadModule("/src/lib/honey/data.server.ts")) as {
      applyAction: (userId: string, action: Action) => Promise<ActionResult>;
      loadWorkspace: (userId: string) => Promise<Workspace>;
    };
    const db = (await vite.ssrLoadModule("/src/lib/db.ts")) as { getSql: () => Promise<Sql> };
    applyAction = data.applyAction;
    loadWorkspace = data.loadWorkspace;
    sql = await db.getSql();

    const ws = await loadWorkspace(USER);
    const home = ws.ledgers.find((jar) => jar.kind === "personal");
    assert.ok(home);
    homeId = home.id;
    await sql.query(
      `insert into accounts (
        id, user_id, name, institution, kind, mask, balance_cents, connected, archived, custom_json, ledger_id
      ) values
        ($1,$2,'Everyday checking','','checking','4418',0,false,false,'[]',$3),
        ($4,$2,'Savings','','savings','9901',0,false,false,'[]',$3)`,
      [CHECKING, USER, homeId, SAVINGS],
    );
  });

  after(async () => {
    await vite?.close();
  });

  async function balance(accountId: string): Promise<number> {
    const rows = await sql.query<{ balance_cents: number }>(
      `select balance_cents from accounts where id = $1 and user_id = $2`,
      [accountId, USER],
    );
    return Number(rows[0]?.balance_cents ?? 0);
  }

  it("persists OFX FITIDs from the adapter row and leaves CSV and QIF ids blank", async () => {
    const ofx = await applyAction(USER, {
      type: "txn.import",
      accountId: CHECKING,
      rows: [
        {
          postedOn: "2026-10-01",
          amountCents: -1240,
          merchant: "Blue Bottle",
          memo: "coffee",
          externalSource: "ofx",
          externalId: "fit-abc",
        },
      ],
    });
    assert.equal(ofx.skipped, 0);
    assert.equal(ofx.patch?.transactions?.[0]?.externalSource, "ofx");
    assert.equal(ofx.patch?.transactions?.[0]?.externalId, "fit-abc");

    const csv = await applyAction(USER, {
      type: "txn.import",
      accountId: CHECKING,
      rows: [
        {
          postedOn: "2026-10-02",
          amountCents: -500,
          merchant: "CSV Market",
          memo: "",
          externalSource: "",
          externalId: "",
        },
      ],
    });
    assert.equal(csv.patch?.transactions?.[0]?.externalSource, "");
    assert.equal(csv.patch?.transactions?.[0]?.externalId, "");

    const qif = await applyAction(USER, {
      type: "txn.import",
      accountId: CHECKING,
      rows: [{ postedOn: "2026-10-03", amountCents: -700, merchant: "QIF Shop", memo: "" }],
    });
    assert.equal(qif.patch?.transactions?.[0]?.externalSource, "");
    assert.equal(qif.patch?.transactions?.[0]?.externalId, "");

    const stored = await sql.query<{ merchant: string; external_source: string; external_id: string }>(
      `select merchant, external_source, external_id from transactions
       where user_id = $1 and merchant in ('Blue Bottle', 'CSV Market', 'QIF Shop')
       order by merchant`,
      [USER],
    );
    assert.deepEqual(stored, [
      { merchant: "Blue Bottle", external_source: "ofx", external_id: "fit-abc" },
      { merchant: "CSV Market", external_source: "", external_id: "" },
      { merchant: "QIF Shop", external_source: "", external_id: "" },
    ]);
  });

  it("counts a unique-index conflict as a skip, leaves the balance alone, and imports the rest", async () => {
    const before = await balance(CHECKING);
    const result = await applyAction(USER, {
      type: "txn.import",
      accountId: CHECKING,
      rows: [
        {
          postedOn: "2026-10-04",
          amountCents: -1240,
          merchant: "Blue Bottle again",
          memo: "",
          externalSource: "ofx",
          externalId: "fit-abc",
        },
        {
          postedOn: "2026-10-05",
          amountCents: -330,
          merchant: "New OFX shop",
          memo: "",
          externalSource: "ofx",
          externalId: "fit-new",
        },
      ],
    });
    assert.equal(result.skipped, 1);
    assert.equal(
      result.patch?.transactions?.some((row) => row.merchant === "Blue Bottle again"),
      false,
    );
    assert.equal(
      result.patch?.transactions?.some((row) => row.externalId === "fit-new"),
      true,
    );
    const after = await balance(CHECKING);
    assert.equal(after, before - 330);
    const dup = await sql.query<{ n: number }>(
      `select count(*)::int as n from transactions where user_id = $1 and external_id = 'fit-abc'`,
      [USER],
    );
    assert.equal(Number(dup[0]?.n), 1);
  });

  it("returns a friendly error when moving a FITID onto an account that already has it", async () => {
    await applyAction(USER, {
      type: "txn.import",
      accountId: SAVINGS,
      rows: [
        {
          postedOn: "2026-10-06",
          amountCents: -800,
          merchant: "Savings shop",
          memo: "",
          externalSource: "ofx",
          externalId: "fit-move",
        },
      ],
    });
    const imported = await applyAction(USER, {
      type: "txn.import",
      accountId: CHECKING,
      rows: [
        {
          postedOn: "2026-10-06",
          amountCents: -800,
          merchant: "Checking shop",
          memo: "",
          externalSource: "ofx",
          externalId: "fit-move",
        },
      ],
    });
    const moving = imported.patch?.transactions?.find((row) => row.externalId === "fit-move");
    assert.ok(moving);
    const checkingBefore = await balance(CHECKING);
    const savingsBefore = await balance(SAVINGS);
    await assert.rejects(
      () =>
        applyAction(USER, {
          type: "txn.save",
          txn: {
            id: moving.id,
            accountId: SAVINGS,
            postedOn: moving.postedOn,
            amountCents: moving.amountCents,
            merchant: moving.merchant,
          },
        }),
      /already has a transaction with this bank id/,
    );
    assert.equal(await balance(CHECKING), checkingBefore);
    assert.equal(await balance(SAVINGS), savingsBefore);
    const still = await sql.query<{ account_id: string }>(
      `select account_id from transactions where id = $1 and user_id = $2`,
      [moving.id, USER],
    );
    assert.equal(still[0]?.account_id, CHECKING);
  });
});
