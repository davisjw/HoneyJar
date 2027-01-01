import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  TOOLS,
  declaredArgumentKeys,
  declaredQueryFromArgs,
  pickDeclaredArguments,
  toolsForScope,
} from "./mcp-tools.ts";
import { transactionQueryWireSchema } from "./txn-query.ts";

const NAMES = [
  "spending_summary",
  "list_accounts",
  "list_transactions",
  "upcoming_bills",
  "net_worth",
  "portfolio",
  "list_goals",
  "list_alerts",
  "list_people",
  "list_documents",
  "list_utilities",
  "list_jars",
  "add_transaction",
];

const TXN_QUERY_KEYS = [
  "accountId",
  "categoryId",
  "cursor",
  "from",
  "limit",
  "personId",
  "source",
  "tag",
  "to",
];

describe("MCP inputSchema", () => {
  it("gives every current tool a draft 2020-12 schema and declares paging filters", () => {
    assert.deepEqual(
      TOOLS.map((tool) => tool.name),
      NAMES,
    );
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    for (const tool of TOOLS) {
      assert.equal(typeof tool.description, "string");
      assert.ok(tool.description.length > 0);
      const validate = ajv.compile(tool.inputSchema);
      assert.equal(validate({}), tool.name !== "add_transaction", tool.name);
      assert.equal(tool.inputSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
      assert.equal(tool.inputSchema.type, "object");
      assert.equal(tool.inputSchema.additionalProperties, false);
    }

    const transactions = TOOLS.find((tool) => tool.name === "list_transactions");
    const jars = TOOLS.find((tool) => tool.name === "list_jars");
    assert.ok(transactions && jars);
    const txProps = transactions.inputSchema.properties as Record<string, unknown>;
    const jarProps = jars.inputSchema.properties as Record<string, unknown>;
    assert.deepEqual(Object.keys(txProps).sort(), TXN_QUERY_KEYS);
    assert.deepEqual(Object.keys(jarProps).sort(), ["id", ...TXN_QUERY_KEYS].sort());
    assert.deepEqual(txProps, transactionQueryWireSchema.properties);
    for (const key of TXN_QUERY_KEYS) {
      assert.deepEqual(
        jarProps[key],
        transactionQueryWireSchema.properties[
          key as keyof typeof transactionQueryWireSchema.properties
        ],
      );
    }
    assert.equal("tags" in txProps, false);
    assert.equal("tags" in jarProps, false);
    assert.match(transactions.description, /cursor/);
    assert.match(transactions.description, /personId/);
    assert.match(transactions.description, /tag/);
    assert.match(jars.description, /cursor/);
    assert.match(jars.description, /id/);

    const validateTx = ajv.compile(transactions.inputSchema);
    assert.equal(validateTx({ from: "2026-01-01", to: "2026-02-01", limit: 50 }), true);
    assert.equal(validateTx({ limit: 50.5 }), false);
    assert.equal(validateTx({ limit: 0 }), false);
    assert.equal(validateTx({ personId: "ada" }), true);
    assert.equal(validateTx({ cursor: "abc" }), true);
    assert.equal(validateTx({ tag: "rent" }), true);
    assert.equal(validateTx({ tag: ["rent", "kids"] }), true);
    assert.equal(validateTx({ tag: [1] }), false);
    assert.equal(validateTx({ tags: "rent" }), false);
    assert.equal(validateTx({ accountId: "checking", categoryId: "rent", source: "import" }), true);

    const validateJars = ajv.compile(jars.inputSchema);
    assert.equal(validateJars({ id: "jar-1", limit: 20 }), true);
    assert.equal(validateJars({ tag: "rent" }), true);
    assert.equal(validateJars({ id: "jar-1", personId: "ada", cursor: "abc" }), true);
    assert.equal(validateJars({ tags: ["rent"] }), false);

    const accounts = TOOLS.find((tool) => tool.name === "list_accounts");
    assert.ok(accounts);
    const validateAccounts = ajv.compile(accounts.inputSchema);
    assert.equal(validateAccounts({ from: "2026-01-01" }), false);

    const add = TOOLS.find((tool) => tool.name === "add_transaction");
    assert.ok(add);
    const validateAdd = ajv.compile(add.inputSchema);
    assert.equal(validateAdd({ accountId: "checking", merchant: "Market", amountCents: -4280 }), true);
    assert.equal(validateAdd({ accountId: "checking", merchant: "Market", amountCents: -42.8 }), false);
    assert.equal(validateAdd({ merchant: "Market" }), false);
    const addProps = add.inputSchema.properties as Record<string, unknown>;
    assert.equal("externalSource" in addProps, false);
    assert.equal("externalId" in addProps, false);
    assert.equal(validateAdd({ accountId: "checking", merchant: "Market", amountCents: -4280, externalSource: "ofx" }), false);
    assert.equal(validateAdd({ accountId: "checking", merchant: "Market", amountCents: -4280, externalId: "fit-1" }), false);
    assert.deepEqual(
      toolsForScope("read").map((tool) => tool.name),
      NAMES.filter((name) => name !== "add_transaction"),
    );
    assert.deepEqual(
      toolsForScope("write").map((tool) => tool.name),
      NAMES,
    );
  });

  it("forwards every declared key and strips undeclared keys", () => {
    const transactions = TOOLS.find((tool) => tool.name === "list_transactions");
    const jars = TOOLS.find((tool) => tool.name === "list_jars");
    const add = TOOLS.find((tool) => tool.name === "add_transaction");
    assert.ok(transactions && jars && add);

    const txArgs = {
      from: "2026-01-01",
      to: "2026-01-31",
      limit: 2,
      cursor: "abc",
      accountId: "checking",
      categoryId: "rent",
      personId: "ada",
      tag: ["kids", "rent"],
      source: "import",
      tags: "should-not-forward",
      merchant: "Market",
      id: "not-for-transactions",
    };
    assert.deepEqual(declaredArgumentKeys(transactions.inputSchema).sort(), TXN_QUERY_KEYS);
    const pickedTx = pickDeclaredArguments(transactions.inputSchema, txArgs);
    assert.deepEqual(Object.keys(pickedTx).sort(), TXN_QUERY_KEYS);
    assert.equal("tags" in pickedTx, false);
    assert.equal("merchant" in pickedTx, false);
    assert.equal("id" in pickedTx, false);

    const txQuery = declaredQueryFromArgs(transactions.inputSchema, txArgs);
    for (const key of [
      "from",
      "to",
      "limit",
      "cursor",
      "accountId",
      "categoryId",
      "personId",
      "source",
    ]) {
      assert.equal(txQuery.get(key), String(txArgs[key as keyof typeof txArgs]), key);
    }
    assert.deepEqual(txQuery.getAll("tag"), ["kids", "rent"]);
    assert.equal(txQuery.has("tags"), false);
    assert.equal(txQuery.has("merchant"), false);
    assert.equal(txQuery.has("id"), false);

    const singleTag = declaredQueryFromArgs(transactions.inputSchema, { tag: "rent" });
    assert.deepEqual(singleTag.getAll("tag"), ["rent"]);

    const blankTag = declaredQueryFromArgs(transactions.inputSchema, { tag: "   " });
    assert.deepEqual(blankTag.getAll("tag"), ["   "]);

    const jarQuery = declaredQueryFromArgs(jars.inputSchema, {
      id: "jar-1",
      personId: "ada",
      cursor: "next",
      limit: 1,
      extra: true,
    });
    assert.equal(jarQuery.get("id"), "jar-1");
    assert.equal(jarQuery.get("personId"), "ada");
    assert.equal(jarQuery.get("cursor"), "next");
    assert.equal(jarQuery.get("limit"), "1");
    assert.equal(jarQuery.has("extra"), false);

    const pickedAdd = pickDeclaredArguments(add.inputSchema, {
      accountId: "checking",
      merchant: "Market",
      amountCents: -100,
      tags: ["rent"],
      cursor: "nope",
      limit: 10,
    });
    assert.deepEqual(Object.keys(pickedAdd).sort(), ["accountId", "amountCents", "merchant", "tags"]);
    assert.equal("cursor" in pickedAdd, false);
    assert.equal("limit" in pickedAdd, false);
  });
});
