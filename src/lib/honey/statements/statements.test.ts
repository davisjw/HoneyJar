import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCsv, parseOfx, parseQif, parseStatement } from "../calc.ts";
import { csvStatementParser } from "./csv.ts";
import { ofxStatementParser } from "./ofx.ts";
import { qifStatementParser } from "./qif.ts";
import {
  detectStatementParser,
  parseRegisteredStatement,
  registerStatementParser,
  removeStatementParser,
  setStatementParserEnabled,
  statementParsers,
} from "./registry.ts";
import { assertStatementParserContract } from "./testing/contract.ts";
import type { StatementParser } from "./types.ts";

const ofx = `OFXHEADER:100
DATA:OFXSGML
<OFX>
<STMTTRN>
<DTPOSTED>20261001
<TRNAMT>-12.40
<FITID>abc
<NAME>Blue Bottle
<MEMO>coffee
</STMTTRN>
</OFX>`;

const csv = "date,amount,merchant\n2026-10-01,-12.40,Blue Bottle";
const qif = "!Type:Bank\nD10/31/2026\nT-12.40\nPBlue Bottle\n^\n";

const declining: StatementParser = {
  id: "declining",
  externalSource: "",
  extensions: [".txt"],
  label: "Declining",
  detect: () => false,
  parse: () => [],
};

describe("statement parser registry", () => {
  it("lists OFX/QFX and CSV, with the frozen CSV catch-all last", () => {
    assert.deepEqual(
      statementParsers().map((parser) => parser.id),
      ["ofx", "csv"],
    );
    assert.equal(statementParsers().at(-1), csvStatementParser);
    assert.equal(ofxStatementParser.externalSource, "ofx");
    assert.deepEqual(ofxStatementParser.extensions, [".ofx", ".qfx"]);
    assert.equal(csvStatementParser.externalSource, "");
    assert.equal(Object.isFrozen(csvStatementParser), true);
    assert.equal(csvStatementParser.detect("date,amount\n2026-10-01,-1"), true);
    assert.equal(csvStatementParser.detect(""), true);
  });

  it("keeps CSV present, last, and impossible to remove or disable", () => {
    const ids = () => statementParsers().map((parser) => parser.id);
    assert.equal(ids().includes("csv"), true);
    assert.equal(ids().at(-1), "csv");

    assert.equal(removeStatementParser("csv"), false);
    assert.equal(setStatementParserEnabled("csv", false), false);
    registerStatementParser({
      id: "csv",
      externalSource: "replaced",
      extensions: [".nope"],
      label: "Not CSV",
      detect: () => false,
      parse: () => [],
    });
    assert.equal(statementParsers().at(-1), csvStatementParser);
    assert.equal(ids().filter((id) => id === "csv").length, 1);
    assert.equal(csvStatementParser.detect("still the built-in"), true);

    const listed = statementParsers();
    assert.equal(Object.isFrozen(listed), true);
    assert.throws(() => {
      (listed as StatementParser[]).pop();
    });
    assert.throws(() => {
      (csvStatementParser as unknown as { detect: (text: string) => boolean }).detect = () => false;
    });
    assert.equal(statementParsers().at(-1), csvStatementParser);

    registerStatementParser(declining);
    try {
      assert.deepEqual(ids(), ["ofx", "declining", "csv"]);
      setStatementParserEnabled("declining", false);
      setStatementParserEnabled("ofx", false);
      assert.deepEqual(ids(), ["csv"]);
      assert.equal(detectStatementParser(ofx), csvStatementParser);
      assert.equal(detectStatementParser(csv), csvStatementParser);
      assert.equal(removeStatementParser("csv"), false);
      assert.equal(setStatementParserEnabled("csv", false), false);
      assert.equal(statementParsers().at(-1), csvStatementParser);
    } finally {
      removeStatementParser("declining");
      setStatementParserEnabled("ofx", true);
      setStatementParserEnabled("declining", true);
    }

    assert.deepEqual(ids(), ["ofx", "csv"]);
    const copy = [...statementParsers()];
    copy.pop();
    assert.equal(statementParsers().at(-1), csvStatementParser);
  });

  it("detects OFX and QFX headers and claims everything else as CSV", () => {
    assert.equal(detectStatementParser(ofx), ofxStatementParser);
    assert.equal(detectStatementParser("<ofx></ofx>").id, "ofx");
    assert.equal(detectStatementParser(csv), csvStatementParser);
    assert.equal(detectStatementParser(qif).id, "csv");
    assert.equal(detectStatementParser("").id, "csv");
  });

  it("parseStatement dispatches OFX and parses everything else as CSV", () => {
    assert.deepEqual(parseStatement(ofx), parseOfx(ofx));
    assert.deepEqual(parseStatement(csv), parseCsv(csv));
    assert.deepEqual(parseRegisteredStatement(csv), parseCsv(csv));
    assert.deepEqual(parseStatement(qif), parseCsv(qif));
    assert.equal(detectStatementParser(qif).id, "csv");
  });

  it("keeps a check number on the row without changing the memo rule", () => {
    const text = `<OFX>
<STMTTRN><DTPOSTED>20261001<TRNAMT>-5.00<CHECKNUM>1042<NAME>Rent</STMTTRN>
<STMTTRN><DTPOSTED>20261002<TRNAMT>-8.00<CHECKNUM>1043</STMTTRN>
</OFX>`;
    const rows = parseOfx(text);
    assert.equal(rows[0]?.checkNumber, "1042");
    assert.equal(rows[0]?.memo, "");
    assert.equal(rows[1]?.checkNumber, "1043");
    assert.equal(rows[1]?.memo, "Check 1043");
    assert.equal(rows[1]?.merchant, "Imported");
  });

  it("passes the adapter contract for OFX and CSV", () => {
    assertStatementParserContract(ofxStatementParser, [ofx]);
    assertStatementParserContract(csvStatementParser, [csv]);
  });
});

describe("QIF adapter", () => {
  it("stays gated out of paste dispatch until HJ-025", () => {
    assert.equal(statementParsers().some((parser) => parser.id === "qif"), false);
    assert.deepEqual(parseStatement(qif), parseCsv(qif));
    assert.equal(parseQif(qif)[0]?.merchant, "Blue Bottle");
    assert.equal(qifStatementParser.parse(qif)[0]?.merchant, "Blue Bottle");
    assert.equal(qifStatementParser.externalSource, "");
    assert.deepEqual(qifStatementParser.extensions, [".qif"]);
  });

  it("passes the adapter contract for QIF", () => {
    assertStatementParserContract(qifStatementParser, [qif]);
  });
});
