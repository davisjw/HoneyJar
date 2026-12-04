import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { pathToFileURL, fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "../db.ts";
import { OPENAI_KEY_UNREADABLE, revealOpenAiKey, runOpenAiAdvisor } from "./openai-key.ts";
import {
  isSecretBoxText,
  openSecret,
  parseSecretBox,
  sealSecret,
  secretKeyId,
} from "./secret-box.server.ts";
import {
  migrateOpenAiKeys,
  migrateOpenAiKeysOnStartup,
  resetSecretsMigrationForTests,
} from "./secrets-migrate.server.ts";

/**
 * F4c coverage that the unit tests around the secret box do not run against
 * Postgres: legacy plaintext still goes out as the Bearer token, migration
 * writes only `hjs1:` envelopes and changes 0 rows on a re-run, profile.update
 * does not re-encrypt, and an old secret still opens a previously sealed key.
 * Each case that sets a secret gets its own HONEYJAR_AUTH_DIR.
 */

const CURRENT = "0123456789abcdef0123456789abcdef";
const OLD = "fedcba9876543210fedcba9876543210";
const LEGACY_KEY = "sk-legacy-plaintext-pass";
const MIGRATE_A = "sk-migrate-alpha";
const MIGRATE_B = "sk-migrate-beta";
const ROTATE_KEY = "sk-rotate-previous";
const CARRY_KEY = "sk-carry-café";
const AC4_KEY = "sk-ac4-original";

const ENV_KEYS = [
  "BETTER_AUTH_SECRET",
  "HONEYJAR_OLD_SECRETS",
  "HONEYJAR_ENV",
  "HONEYJAR_AUTH_DIR",
  "HONEYJAR_FILES_DIR",
] as const;

const savedEnv = new Map<string, string | undefined>(ENV_KEYS.map((key) => [key, process.env[key]]));

const f4cGlobal = globalThis as typeof globalThis & { __honeyjarF4cSql?: Sql };

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const srcRoot = `${path.join(repoRoot, "src")}${path.sep}`;
const KNOWN_EXT = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".node"]);

const dbMockUrl =
  "data:text/javascript," +
  encodeURIComponent(
    [
      "export function getSql() {",
      "  const current = globalThis.__honeyjarF4cSql;",
      "  if (!current) throw new Error('F4c test SQL is not installed.');",
      "  return Promise.resolve(current);",
      "}",
    ].join("\n"),
  );

function resolveExtension(abs: string): string | undefined {
  if (existsSync(abs)) {
    try {
      if (statSync(abs).isFile()) return abs;
    } catch {
      // A directory falls through to index files.
    }
  }
  for (const ext of [".ts", ".tsx", ".js", ".mjs"]) {
    if (existsSync(abs + ext) && statSync(abs + ext).isFile()) return abs + ext;
  }
  for (const ext of ["/index.ts", "/index.js", "/index.mjs"]) {
    if (existsSync(abs + ext)) return abs + ext;
  }
  return undefined;
}

const moduleHooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/db" || specifier === "@/lib/db.ts") {
      return { url: dbMockUrl, shortCircuit: true };
    }
    const parent = context.parentURL;
    const fromSrc = parent?.startsWith("file:") && fileURLToPath(parent).startsWith(srcRoot);
    if (fromSrc && specifier.startsWith("@/")) {
      const hit = resolveExtension(path.join(repoRoot, "src", specifier.slice(2)));
      if (hit) return nextResolve(pathToFileURL(hit).href, context);
    }
    if (fromSrc && (specifier.startsWith("./") || specifier.startsWith("../")) && !KNOWN_EXT.has(path.extname(specifier))) {
      const hit = resolveExtension(path.resolve(path.dirname(fileURLToPath(parent as string)), specifier));
      if (hit) return nextResolve(pathToFileURL(hit).href, context);
    }
    return nextResolve(specifier, context);
  },
});

after(() => moduleHooks.deregister());

afterEach(() => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  delete f4cGlobal.__honeyjarF4cSql;
  resetSecretsMigrationForTests();
});

function useIsolatedSecrets(secret: string, old?: string): void {
  process.env.HONEYJAR_AUTH_DIR = mkdtempSync(path.join(tmpdir(), "honeyjar-f4c-auth-"));
  process.env.HONEYJAR_FILES_DIR = mkdtempSync(path.join(tmpdir(), "honeyjar-f4c-files-"));
  process.env.BETTER_AUTH_SECRET = secret;
  if (old === undefined) delete process.env.HONEYJAR_OLD_SECRETS;
  else process.env.HONEYJAR_OLD_SECRETS = old;
  delete process.env.HONEYJAR_ENV;
}

let migrationFiles: string[] | undefined;

async function migrationSql(): Promise<string[]> {
  if (migrationFiles) return migrationFiles;
  const dir = path.join(repoRoot, "migrations");
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  migrationFiles = await Promise.all(names.map((name) => readFile(path.join(dir, name), "utf8")));
  return migrationFiles;
}

type TestDb = { pg: PGlite; sql: Sql; updateCount: () => number };

async function openDb(): Promise<TestDb> {
  const pg = new PGlite();
  await pg.waitReady;
  for (const file of await migrationSql()) await pg.exec(file);
  const state = { updates: 0 };
  const run = async <T>(text: string, params: unknown[]): Promise<T[]> => {
    if (/^\s*update\b/i.test(text)) state.updates += 1;
    const result = await pg.query<T>(text, params);
    return result.rows;
  };
  const sql = (async <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    let text = strings[0] ?? "";
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1] ?? ""}`;
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T = Record<string, unknown>>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { pg, sql, updateCount: () => state.updates };
}

async function withDb<T>(fn: (db: TestDb) => Promise<T>): Promise<T> {
  const db = await openDb();
  try {
    return await fn(db);
  } finally {
    await db.pg.close();
  }
}

async function insertKey(sql: Sql, userId: string, openaiKey: string): Promise<void> {
  await sql.query("insert into profiles (user_id, openai_key) values ($1, $2)", [userId, openaiKey]);
}

async function selectOpenAiKeys(sql: Sql): Promise<string[]> {
  const rows = await sql.query<{ openai_key: string }>(
    "select openai_key from profiles order by user_id",
  );
  return rows.map((row) => String(row.openai_key));
}

function assertOnlyHjs1(keys: string[], secret = CURRENT): void {
  assert.ok(keys.length > 0);
  for (const key of keys) {
    assert.equal(key.startsWith("hjs1:"), true);
    assert.equal(isSecretBoxText(key), true);
    const envelope = parseSecretBox(key);
    assert.equal(envelope.v, 1);
    assert.equal(envelope.kid, secretKeyId(secret));
    assert.equal(key.includes("sk-"), false);
  }
}

type MockOpenAi = {
  fetchImpl: typeof fetch;
  seen: () => string[];
  close: () => Promise<void>;
};

function openMockOpenAi(): Promise<MockOpenAi> {
  const seen: string[] = [];
  const server: Server = createServer((req, res) => {
    seen.push(req.headers.authorization ?? "");
    req.resume();
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: "Noted." } }] }));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("mock OpenAI server did not bind"));
        return;
      }
      const fetchImpl: typeof fetch = (url, init) => {
        const target = new URL(String(url));
        target.protocol = "http:";
        target.hostname = "127.0.0.1";
        target.port = String(address.port);
        return fetch(target, init);
      };
      resolve({
        fetchImpl,
        seen: () => seen.slice(),
        close: () =>
          new Promise((done, fail) => {
            server.close((err) => (err ? fail(err) : done()));
          }),
      });
    });
  });
}

const advisorMessages = [{ role: "user", content: "What did we spend on groceries?" }];

async function expectBearer(storedKey: string, plain: string): Promise<void> {
  const mock = await openMockOpenAi();
  try {
    const text = await runOpenAiAdvisor({
      storedKey,
      model: "gpt-4.1-mini",
      messages: advisorMessages,
      fetchImpl: mock.fetchImpl,
    });
    assert.equal(text, "Noted.");
    assert.deepEqual(mock.seen(), [`Bearer ${plain}`]);
  } finally {
    await mock.close();
  }
}

describe("F4c openai key", () => {
  it("sends a legacy plaintext openai_key as the Bearer token", async () => {
    useIsolatedSecrets(CURRENT);
    await withDb(async ({ sql }) => {
      await insertKey(sql, "legacy-user", LEGACY_KEY);
      const stored = await selectOpenAiKeys(sql);
      assert.deepEqual(stored, [LEGACY_KEY]);
      assert.equal(isSecretBoxText(stored[0] ?? ""), false);
      assert.equal(revealOpenAiKey(stored[0] ?? ""), LEGACY_KEY);
      await expectBearer(stored[0] ?? "", LEGACY_KEY);
    });
  });

  it("migration and production startup write only hjs1 envelopes and a re-run changes 0 rows", async () => {
    const cli = readFileSync(new URL("../../../scripts/secrets-migrate.ts", import.meta.url), "utf8");
    const startup = readFileSync(new URL("./secrets-migrate.server.ts", import.meta.url), "utf8");
    assert.match(cli, /migrateOpenAiKeys\(await getSql\(\)/);
    assert.match(startup, /await migrateOpenAiKeys\(await getSql\(\)\)/);

    useIsolatedSecrets(CURRENT);
    await withDb(async ({ sql, updateCount }) => {
      await insertKey(sql, "a", MIGRATE_A);
      await insertKey(sql, "b", MIGRATE_B);
      const lines: string[] = [];
      const first = await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      assert.deepEqual(first, { examined: 2, rewritten: 2, unchanged: 0, failed: 0 });
      assert.equal(lines[0], "secrets:migrate examined=2 rewritten=2 unchanged=0 failed=0");
      assert.equal(lines.join("\n").includes(MIGRATE_A), false);
      assert.equal(lines.join("\n").includes(MIGRATE_B), false);
      const sealed = await selectOpenAiKeys(sql);
      assertOnlyHjs1(sealed);
      assert.equal(openSecret(sealed[0] ?? "", "openai-key", { secret: CURRENT, oldSecrets: "" }), MIGRATE_A);
      assert.equal(openSecret(sealed[1] ?? "", "openai-key", { secret: CURRENT, oldSecrets: "" }), MIGRATE_B);
      assert.equal(updateCount(), 2);

      const second = await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      assert.deepEqual(second, { examined: 2, rewritten: 0, unchanged: 2, failed: 0 });
      assert.deepEqual(await selectOpenAiKeys(sql), sealed);
      assert.equal(updateCount(), 2);
    });

    useIsolatedSecrets(CURRENT);
    process.env.HONEYJAR_ENV = "production";
    resetSecretsMigrationForTests();
    await withDb(async ({ sql, updateCount }) => {
      await insertKey(sql, "a", MIGRATE_A);
      await insertKey(sql, "b", MIGRATE_B);
      let runs = 0;
      const lines: string[] = [];
      delete process.env.HONEYJAR_ENV;
      await migrateOpenAiKeysOnStartup(async () => {
        runs += 1;
        await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      });
      assert.equal(runs, 0);
      assert.deepEqual(await selectOpenAiKeys(sql), [MIGRATE_A, MIGRATE_B]);

      process.env.HONEYJAR_ENV = "production";
      await migrateOpenAiKeysOnStartup(async () => {
        runs += 1;
        await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      });
      assert.equal(runs, 1);
      assert.equal(lines[0], "secrets:migrate examined=2 rewritten=2 unchanged=0 failed=0");
      assert.equal(lines.join("\n").includes(MIGRATE_A), false);
      assert.equal(lines.join("\n").includes(MIGRATE_B), false);
      const sealed = await selectOpenAiKeys(sql);
      assertOnlyHjs1(sealed);
      assert.equal(openSecret(sealed[0] ?? "", "openai-key"), MIGRATE_A);
      assert.equal(openSecret(sealed[1] ?? "", "openai-key"), MIGRATE_B);
      assert.equal(updateCount(), 2);

      await migrateOpenAiKeysOnStartup(async () => {
        runs += 1;
        await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      });
      assert.equal(runs, 1);
      const again = await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      assert.deepEqual(again, { examined: 2, rewritten: 0, unchanged: 2, failed: 0 });
      assert.deepEqual(await selectOpenAiKeys(sql), sealed);
      assert.equal(updateCount(), 2);
    });
  });

  it("profile.update without openaiKey leaves the stored envelope byte-identical", async () => {
    useIsolatedSecrets(CURRENT);
    const envelope = sealSecret(CARRY_KEY, "openai-key", { secret: CURRENT, oldSecrets: "" });
    await withDb(async ({ sql }) => {
      await insertKey(sql, "owner", envelope);
      f4cGlobal.__honeyjarF4cSql = sql;
      const { applyAction } = await import("./data.server.ts");
      const patch = { displayName: "Northwind household" };
      assert.equal(Object.hasOwn(patch, "openaiKey"), false);
      const result = await applyAction("owner", { type: "profile.update", patch });
      assert.deepEqual(result, {});
      const rows = await sql.query<{ openai_key: string; display_name: string }>(
        "select openai_key, display_name from profiles where user_id = $1",
        ["owner"],
      );
      assert.equal(rows[0]?.display_name, "Northwind household");
      assert.equal(rows[0]?.openai_key, envelope);
      assert.equal(openSecret(rows[0]?.openai_key ?? "", "openai-key", { secret: CURRENT, oldSecrets: "" }), CARRY_KEY);
    });
  });

  it("HONEYJAR_OLD_SECRETS decrypts a value sealed under the previous secret", async () => {
    const sealed = sealSecret(ROTATE_KEY, "openai-key", { secret: OLD, oldSecrets: "" });
    useIsolatedSecrets(CURRENT);
    await assert.rejects(
      async () => revealOpenAiKey(sealed),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message, OPENAI_KEY_UNREADABLE);
        assert.equal(err.message.includes(ROTATE_KEY), false);
        assert.equal(err.message.includes(sealed), false);
        return true;
      },
    );

    useIsolatedSecrets(CURRENT, OLD);
    const migrated = await withDb(async ({ sql }) => {
      await insertKey(sql, "rotated", sealed);
      const stored = await selectOpenAiKeys(sql);
      assert.deepEqual(stored, [sealed]);
      assert.equal(revealOpenAiKey(stored[0] ?? ""), ROTATE_KEY);
      assert.equal(openSecret(stored[0] ?? "", "openai-key"), ROTATE_KEY);

      const lines: string[] = [];
      const wrapped = await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      assert.deepEqual(wrapped, { examined: 1, rewritten: 1, unchanged: 0, failed: 0 });
      assert.equal(lines.join("\n").includes(ROTATE_KEY), false);
      const next = await selectOpenAiKeys(sql);
      assert.notEqual(next[0], sealed);
      assertOnlyHjs1(next);
      assert.equal(openSecret(next[0] ?? "", "openai-key", { secret: CURRENT, oldSecrets: "" }), ROTATE_KEY);
      return next[0] ?? "";
    });

    useIsolatedSecrets(CURRENT);
    assert.equal(revealOpenAiKey(migrated), ROTATE_KEY);
  });

  it("after migration the mock OpenAI server receives Bearer of the original key", async () => {
    const advisor = readFileSync(new URL("./fns.ts", import.meta.url), "utf8");
    assert.match(advisor, /runOpenAiAdvisor\(/);
    assert.match(advisor, /storedKey: rows\[0\]\?\.openai_key \?\? ""/);

    useIsolatedSecrets(CURRENT);
    await withDb(async ({ sql, updateCount }) => {
      await insertKey(sql, "advisor", AC4_KEY);
      const lines: string[] = [];
      const first = await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      assert.deepEqual(first, { examined: 1, rewritten: 1, unchanged: 0, failed: 0 });
      assert.equal(lines.join("\n").includes(AC4_KEY), false);
      const sealed = await selectOpenAiKeys(sql);
      assertOnlyHjs1(sealed);
      assert.equal(sealed.includes(AC4_KEY), false);
      assert.equal(openSecret(sealed[0] ?? "", "openai-key"), AC4_KEY);
      await expectBearer(sealed[0] ?? "", AC4_KEY);

      const again = await migrateOpenAiKeys(sql, { log: (line) => lines.push(line) });
      assert.deepEqual(again, { examined: 1, rewritten: 0, unchanged: 1, failed: 0 });
      assert.deepEqual(await selectOpenAiKeys(sql), sealed);
      assert.equal(updateCount(), 1);
    });
  });
});
