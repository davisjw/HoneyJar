import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { statementAccept, statementFormatLabel, statementImportLinkLabel } from "../../lib/honey/calc.ts";
import {
  registerStatementParser,
  removeStatementParser,
} from "../../lib/honey/statements/registry.ts";
import type { StatementParser } from "../../lib/honey/statements/types.ts";

const money = readFileSync(new URL("./screens/money.tsx", import.meta.url), "utf8");
const desk = readFileSync(new URL("./screens/desk.tsx", import.meta.url), "utf8");
const review = readFileSync(new URL("./screens/import-review.tsx", import.meta.url), "utf8");

describe("import modal and accounts copy", () => {
  it("reads the file accept list and format label from the registry helpers", () => {
    assert.match(money, /accept=\{fileAccept\}/);
    assert.match(money, /statementAccept\(\)/);
    assert.match(money, /statementFormatLabel\(\)/);
    assert.match(money, /label=\{formatLabel\}/);
    assert.doesNotMatch(money, /accept="\.csv,\.ofx,\.qfx/);
    assert.doesNotMatch(money, /CSV, OFX, or QFX/);
    assert.equal(statementFormatLabel(), "CSV, OFX, QFX, or QIF");
    assert.equal(statementAccept().includes(".qif"), true);
  });

  it("reads the Accounts import link from the same format label", () => {
    assert.match(desk, /statementImportLinkLabel\(\)/);
    assert.match(desk, /statementFormatLabel\(\)/);
    assert.doesNotMatch(desk, /Import a CSV or OFX/);
    assert.doesNotMatch(desk, /CSV, OFX, or QFX/);
    assert.equal(statementImportLinkLabel(), "Import a CSV, OFX, QFX, or QIF");
  });

  it("picks up a newly registered adapter without editing the screens", () => {
    const ledger: StatementParser = {
      id: "ledger-ui",
      externalSource: "",
      extensions: [".ledger"],
      label: "Ledger",
      detect: () => false,
      parse: () => [],
    };
    registerStatementParser(ledger);
    try {
      assert.equal(statementAccept().includes(".ledger"), true);
      assert.match(statementFormatLabel(), /Ledger/);
      assert.match(statementImportLinkLabel(), /Ledger/);
      assert.match(money, /statementAccept\(\)/);
      assert.match(desk, /statementImportLinkLabel\(\)/);
    } finally {
      removeStatementParser("ledger-ui");
    }
  });

  it("surfaces file errors, file warnings, per-row warnings, and the account hint", () => {
    assert.match(money, /statementImportReview/);
    assert.match(money, /preview\?\.errors/);
    assert.match(money, /preview\?\.warnings/);
    assert.match(money, /Account hint:/);
    assert.match(money, /warnings: row\.warnings/);
    assert.match(review, /row\.warnings/);
    assert.match(review, /Account hint:/);
    assert.match(review, /warnings\.map/);
  });
});
