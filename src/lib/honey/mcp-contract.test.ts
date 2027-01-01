import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import { TOOLS, toolsForScope } from "./mcp-tools.ts";
import { transactionQueryWireSchema } from "./txn-query.ts";

const DRAFT = "https://json-schema.org/draft/2020-12/schema";

describe("MCP tools/list contract", () => {
  it("imports no database driver", () => {
    const tools = readFileSync(new URL("./mcp-tools.ts", import.meta.url), "utf8");
    const testSource = readFileSync(new URL("./mcp-contract.test.ts", import.meta.url), "utf8");
    assert.doesNotMatch(tools, /@\/lib\/db|pglite|data\.server|from ["']pg["']/);
    assert.doesNotMatch(testSource, /@electric-sql\/pglite|from ["']pg["']|@\/lib\/db|data\.server/);
  });

  it("validates every tools/list inputSchema as JSON Schema draft 2020-12", () => {
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    assert.equal(TOOLS.length > 0, true);
    for (const tool of TOOLS) {
      assert.equal(typeof tool.name, "string");
      assert.equal(typeof tool.description, "string");
      assert.equal(tool.inputSchema.$schema, DRAFT);
      assert.equal(tool.inputSchema.type, "object");
      const validate = ajv.compile(tool.inputSchema);
      assert.equal(typeof validate, "function", tool.name);
      assert.equal(ajv.errors, null);
    }
    const listed = toolsForScope("read");
    assert.equal(
      listed.every((tool) => tool.inputSchema.$schema === DRAFT),
      true,
    );
    assert.equal(
      listed.some((tool) => tool.name === "add_transaction"),
      false,
    );
  });

  it("declares list_transactions and list_jars paging arguments on the shared wire schema", () => {
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    const transactions = TOOLS.find((tool) => tool.name === "list_transactions");
    const jars = TOOLS.find((tool) => tool.name === "list_jars");
    assert.ok(transactions && jars);
    ajv.compile(transactionQueryWireSchema);
    const validateTx = ajv.compile(transactions.inputSchema);
    const validateJars = ajv.compile(jars.inputSchema);
    assert.equal(
      validateTx({
        personId: "ada",
        cursor: "abc",
        tag: ["rent", "kids"],
        limit: 50,
        from: "2026-01-01",
        to: "2026-01-31",
        accountId: "checking",
        categoryId: "rent",
        source: "import",
      }),
      true,
    );
    assert.equal(validateTx({ tags: ["rent"] }), false);
    assert.equal(validateJars({ id: "jar-1", personId: "ada", cursor: "next" }), true);
    assert.equal(validateJars({ tags: "rent" }), false);
  });
});
