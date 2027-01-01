import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { createServer, type ViteDevServer } from "vite";
import { parseStatement } from "./calc.ts";
import {
  alreadyImportedNote,
  exactBankIdHits,
  type ExistingBankId,
} from "./import-dedupe.ts";
import type { Action, ActionResult, Workspace } from "./types.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const USER = "dedupe_ada";
const CHECKING = "dedupe_checking";
const SAVINGS = "dedupe_savings";
const TEST_SOURCE = "acme-bank";

type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

type Engine = {
  query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
};

type Probe = {
  key: string;
  accountId: string;
  postedOn: string;
  amountCents: number;
  merchant: string;
  memo: string;
  externalSource?: string;
  externalId?: string;
};

function ofxFile(
  rows: { date: string; amount: string; name: string; fitid?: string }[],
): string {
  const body = rows
    .map((row) => {
      const fit = row.fitid == null ? "" : `<FITID>${row.fitid}\n`;
      return `<STMTTRN>
<DTPOSTED>${row.date}
<TRNAMT>${row.amount}
${fit}<NAME>${row.name}
</STMTTRN>`;
    })
    .join("\n");
  return `OFXHEADER:100
DATA:OFXSGML
<OFX>
${body}
</OFX>`;
}

function probesFrom(
  text: string,
  accountId: string,
  source = "",
): Probe[] {
  return parseStatement(text).map((row, index) => ({
    key: `${index}-${row.postedOn}-${row.amountCents}`,
    accountId,
    postedOn: row.postedOn,
    amountCents: row.amountCents,
    merchant: row.merchant,
    memo: row.memo,
    externalSource: source || row.externalSource,
    externalId: row.externalId,
  }));
}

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

async function scopedExisting(
  engine: Engine,
  owner: string,
  accountId: string,
  ledgerId: string,
  ids: string[],
): Promise<ExistingBankId[]> {
  if (!ids.length) return [];
  const placeholders = ids.map((_, index) => `$${index + 4}`).join(", ");
  const rows = await engine.query(
    `select account_id, external_source, external_id from transactions
     where user_id = $1 and account_id = $2 and ledger_id = $3
       and external_id <> '' and external_id in (${placeholders})`,
    [owner, accountId, ledgerId, ...ids],
  );
  return rows.map((row) => ({
    accountId: String(row.account_id),
    externalSource: String(row.external_source ?? ""),
    externalId: String(row.external_id ?? ""),
  }));
}

describe("exact bank-id dedupe", () => {
  it("keys on the adapter source and does not hard-code a format name", () => {
    const source = "ledgerlink";
    const hits = exactBankIdHits(
      [
        { key: "a", accountId: "checking", externalSource: source, externalId: "fit-1" },
        { key: "b", accountId: "checking", externalSource: "other-bank", externalId: "fit-1" },
      ],
      [{ accountId: "checking", externalSource: source, externalId: "fit-1" }],
    );
    assert.equal(hits.has("a"), true);
    assert.equal(hits.has("b"), false);
    assert.match(hits.get("a") ?? "", /Already imported \(bank ID fit-1\)/);
  });

  it("marks a later duplicate of an earlier batch row and leaves empty ids unmatched", () => {
    const hits = exactBankIdHits(
      [
        { key: "first", accountId: "checking", externalSource: TEST_SOURCE, externalId: "dup-1" },
        { key: "later", accountId: "checking", externalSource: TEST_SOURCE, externalId: "dup-1" },
        { key: "blank", accountId: "checking", externalSource: TEST_SOURCE, externalId: "" },
        { key: "other", accountId: "savings", externalSource: TEST_SOURCE, externalId: "dup-1" },
      ],
      [],
    );
    assert.equal(hits.has("first"), false);
    assert.equal(hits.get("later"), alreadyImportedNote("dup-1"));
    assert.equal(hits.has("blank"), false);
    assert.equal(hits.has("other"), false);
  });

  it("truncates a long bank id in the review note", () => {
    const long = `${"x".repeat(31)}😀${"y".repeat(20)}`;
    const note = alreadyImportedNote(long);
    assert.match(note, /^Already imported \(bank ID x{31}…\)$/);
    assert.equal(note.includes("😀"), false);
    assert.equal(note.includes("\uD83D"), false);
  });

  it("keeps the format name out of the dedupe path", () => {
    const files = [
      "src/lib/honey/import-dedupe.ts",
      "src/lib/honey/data.server.ts",
      "src/components/honey/screens/import-review.tsx",
    ];
    for (const file of files) {
      const text = readFileSync(path.join(root, file), "utf8");
      const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      assert.doesNotMatch(code, /['"]ofx['"]/i, file);
    }
    const match = readFileSync(path.join(root, "src/lib/honey/data.server.ts"), "utf8");
    const start = match.indexOf('case "txn.match"');
    const end = match.indexOf('case "txn.import"');
    assert.ok(start >= 0 && end > start);
    assert.match(match.slice(start, end), /exactBankIdHits/);
    assert.match(match.slice(start, end), /external_id in/);
  });
});

async function assertScopedLookup(engine: Engine) {
  await engine.query(
    `insert into transactions (
      id, user_id, account_id, posted_on, amount_cents, merchant, ledger_id, external_source, external_id
    ) values
      ('keep', 'ada', 'checking', '2026-10-01', -100, 'Kept', 'home', $1, 'fit-1'),
      ('other-acct', 'ada', 'savings', '2026-10-01', -100, 'Saved', 'home', $1, 'fit-1'),
      ('other-user', 'bea', 'checking', '2026-10-01', -100, 'Bea', 'home', $1, 'fit-1'),
      ('other-jar', 'ada', 'checking', '2026-10-02', -200, 'Jar', 'away', $1, 'fit-2')`,
    [TEST_SOURCE],
  );
  const found = await scopedExisting(engine, "ada", "checking", "home", ["fit-1", "fit-2", "missing"]);
  assert.deepEqual(
    found.map((row) => row.externalId).sort(),
    ["fit-1"],
  );
  const hits = exactBankIdHits(
    [
      { key: "same", accountId: "checking", externalSource: TEST_SOURCE, externalId: "fit-1" },
      { key: "fresh", accountId: "checking", externalSource: TEST_SOURCE, externalId: "fit-9" },
      { key: "blank", accountId: "checking", externalSource: TEST_SOURCE, externalId: "" },
    ],
    found,
  );
  assert.equal(hits.has("same"), true);
  assert.equal(hits.has("fresh"), false);
  assert.equal(hits.has("blank"), false);

  const again = await engine.query(
    `insert into transactions (
      id, user_id, account_id, posted_on, amount_cents, merchant, ledger_id, external_source, external_id
    ) values ('dup', 'ada', 'checking', '2026-10-03', -100, 'Dup', 'home', $1, 'fit-1')
    on conflict (user_id, account_id, external_source, external_id) where external_id <> '' do nothing
    returning id`,
    [TEST_SOURCE],
  );
  assert.equal(again.length, 0);
}

describe("scoped bank-id lookup", () => {
  it("reads only the household, account, ledger, and candidate ids on PGLite", async () => {
    const engine = await openPglite();
    try {
      await assertScopedLookup(engine);
    } finally {
      await engine.close();
    }
  });

  const pgUrl = process.env.DATABASE_URL?.trim();
  it(
    "reads only the household, account, ledger, and candidate ids on Postgres",
    { skip: pgUrl ? false : "set DATABASE_URL to run the Postgres bank-id lookup" },
    async () => {
      const engine = await openPostgres(pgUrl ?? "");
      try {
        await assertScopedLookup(engine);
      } finally {
        await engine.close();
      }
    },
  );
});

describe("import review exact bank-id match", () => {
  let vite: ViteDevServer;
  let applyAction: (userId: string, action: Action) => Promise<ActionResult>;
  let loadWorkspace: (userId: string) => Promise<Workspace>;
  let sql: Sql;
  let homeId = "";

  before(async () => {
    process.env.PGLITE_DATA_DIR = await mkdtemp(path.join(tmpdir(), "honeyjar-import-dedupe-"));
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

  async function countTxns(): Promise<number> {
    const rows = await sql.query<{ n: number }>(
      `select count(*)::int as n from transactions where user_id = $1`,
      [USER],
    );
    return Number(rows[0]?.n ?? 0);
  }

  async function importWaiting(probes: Probe[], matches: ActionResult["matches"]) {
    const ignored = new Set(
      (matches ?? []).filter((row) => row.alreadyImported).map((row) => row.key),
    );
    const waiting = probes.filter((row) => !ignored.has(row.key));
    if (!waiting.length) return { skipped: 0, created: 0 };
    const result = await applyAction(USER, {
      type: "txn.import",
      accountId: CHECKING,
      rows: waiting.map((row) => ({
        postedOn: row.postedOn,
        amountCents: row.amountCents,
        merchant: row.merchant,
        memo: row.memo,
        accountId: row.accountId,
        externalSource: row.externalSource,
        externalId: row.externalId,
      })),
    });
    return { skipped: result.skipped ?? 0, created: result.patch?.transactions?.length ?? 0 };
  }

  it("AC1: importing the same OFX twice marks every row already imported and creates 0 rows", async () => {
    const file = ofxFile([
      { date: "20261001", amount: "-12.40", name: "Blue Bottle", fitid: "ac1-a" },
      { date: "20261002", amount: "-8.00", name: "Corner Market", fitid: "ac1-b" },
      { date: "20261003", amount: "-3.50", name: "Bus Fare", fitid: "ac1-c" },
    ]);
    const first = probesFrom(file, CHECKING);
    const firstMatch = await applyAction(USER, { type: "txn.match", rows: first });
    assert.equal(
      (firstMatch.matches ?? []).every((row) => !row.alreadyImported),
      true,
    );
    const imported = await importWaiting(first, firstMatch.matches);
    assert.equal(imported.created, 3);
    const before = await countTxns();

    const second = probesFrom(file, CHECKING);
    const secondMatch = await applyAction(USER, { type: "txn.match", rows: second });
    assert.equal(secondMatch.matches?.length, 3);
    assert.equal(
      (secondMatch.matches ?? []).every((row) => row.alreadyImported),
      true,
    );
    for (const row of secondMatch.matches ?? []) {
      assert.match(row.note ?? "", /^Already imported \(bank ID /);
    }
    const recommit = await importWaiting(second, secondMatch.matches);
    assert.equal(recommit.created, 0);
    assert.equal(await countTxns(), before);
  });

  it("AC2: overlapping OFX files import only the rows that are not already present", async () => {
    const shared = Array.from({ length: 10 }, (_, index) => ({
      date: `202611${String(index + 1).padStart(2, "0")}`,
      amount: `-${(index + 1).toFixed(2)}`,
      name: `Shared ${index + 1}`,
      fitid: `ac2-shared-${index + 1}`,
    }));
    const firstOnly = Array.from({ length: 5 }, (_, index) => ({
      date: `202611${String(index + 11).padStart(2, "0")}`,
      amount: `-${(index + 20).toFixed(2)}`,
      name: `First ${index + 1}`,
      fitid: `ac2-first-${index + 1}`,
    }));
    const secondOnly = Array.from({ length: 5 }, (_, index) => ({
      date: `202611${String(index + 16).padStart(2, "0")}`,
      amount: `-${(index + 30).toFixed(2)}`,
      name: `Second ${index + 1}`,
      fitid: `ac2-second-${index + 1}`,
    }));

    const fileA = probesFrom(ofxFile([...firstOnly, ...shared]), CHECKING);
    const matchA = await applyAction(USER, { type: "txn.match", rows: fileA });
    const importedA = await importWaiting(fileA, matchA.matches);
    assert.equal(importedA.created, 15);

    const fileB = probesFrom(ofxFile([...shared, ...secondOnly]), CHECKING);
    const matchB = await applyAction(USER, { type: "txn.match", rows: fileB });
    const already = (matchB.matches ?? []).filter((row) => row.alreadyImported);
    const fresh = (matchB.matches ?? []).filter((row) => !row.alreadyImported);
    assert.equal(already.length, 10);
    assert.equal(fresh.length, 5);
    const importedB = await importWaiting(fileB, matchB.matches);
    assert.equal(importedB.created, 5);

    const stored = await sql.query<{ n: number }>(
      `select count(*)::int as n from transactions
       where user_id = $1 and external_id like 'ac2-%'`,
      [USER],
    );
    assert.equal(Number(stored[0]?.n), 20);
  });

  it("AC5: a row with an empty FITID falls back to fuzzy matching", async () => {
    await applyAction(USER, {
      type: "txn.import",
      accountId: CHECKING,
      rows: [
        {
          postedOn: "2026-12-01",
          amountCents: -1240,
          merchant: "Blue Bottle Coffee",
          memo: "",
          externalSource: "",
          externalId: "",
        },
      ],
    });
    const file = ofxFile([{ date: "20261202", amount: "-12.40", name: "blue bottle" }]);
    const probes = probesFrom(file, CHECKING);
    assert.equal(probes[0]?.externalId, "");
    const matched = await applyAction(USER, { type: "txn.match", rows: probes });
    const hit = matched.matches?.[0];
    assert.equal(hit?.alreadyImported ?? false, false);
    assert.ok((hit?.txns.length ?? 0) >= 1);
    assert.equal(hit?.txns[0]?.merchant, "Blue Bottle Coffee");
  });

  it("marks a later duplicate bank id inside the same review batch", async () => {
    const matched = await applyAction(USER, {
      type: "txn.match",
      rows: [
        {
          key: "batch-1",
          accountId: CHECKING,
          postedOn: "2026-12-12",
          amountCents: -210,
          merchant: "Batch shop",
          memo: "",
          externalSource: TEST_SOURCE,
          externalId: "batch-dup",
        },
        {
          key: "batch-2",
          accountId: CHECKING,
          postedOn: "2026-12-12",
          amountCents: -210,
          merchant: "Batch shop",
          memo: "",
          externalSource: TEST_SOURCE,
          externalId: "batch-dup",
        },
      ],
    });
    assert.equal(matched.matches?.[0]?.alreadyImported ?? false, false);
    assert.equal(matched.matches?.[1]?.alreadyImported, true);
    assert.match(matched.matches?.[1]?.note ?? "", /Already imported \(bank ID batch-dup\)/);
  });

  it("does not treat the same bank id on another account as already imported", async () => {
    await applyAction(USER, {
      type: "txn.import",
      accountId: SAVINGS,
      rows: [
        {
          postedOn: "2026-12-10",
          amountCents: -500,
          merchant: "Savings shop",
          memo: "",
          externalSource: TEST_SOURCE,
          externalId: "cross-acct",
        },
      ],
    });
    const matched = await applyAction(USER, {
      type: "txn.match",
      rows: [
        {
          key: "checking-cross",
          accountId: CHECKING,
          postedOn: "2026-12-10",
          amountCents: -500,
          merchant: "Checking shop",
          memo: "",
          externalSource: TEST_SOURCE,
          externalId: "cross-acct",
        },
      ],
    });
    assert.equal(matched.matches?.[0]?.alreadyImported ?? false, false);
  });
});
