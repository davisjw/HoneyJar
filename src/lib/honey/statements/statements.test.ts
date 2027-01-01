import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCsv, parseOfx, parseQif, parseStatement, parseStatementResult } from "../calc.ts";
import { csvStatementParser } from "./csv.ts";
import { statementImportReview } from "./import-review.ts";
import { ofxStatementParser } from "./ofx.ts";
import { qifStatementParser } from "./qif.ts";
import {
  detectStatementParser,
  parseRegisteredStatement,
  registerStatementParser,
  removeStatementParser,
  setStatementParserEnabled,
  statementAccept,
  statementFormatLabel,
  statementImportLinkLabel,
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
  it("lists QIF, OFX/QFX, and CSV, with the frozen CSV catch-all last", () => {
    assert.deepEqual(
      statementParsers().map((parser) => parser.id),
      ["qif", "ofx", "csv"],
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
      assert.deepEqual(ids(), ["qif", "ofx", "declining", "csv"]);
      setStatementParserEnabled("declining", false);
      setStatementParserEnabled("ofx", false);
      setStatementParserEnabled("qif", false);
      assert.deepEqual(ids(), ["csv"]);
      assert.equal(detectStatementParser(ofx), csvStatementParser);
      assert.equal(detectStatementParser(csv), csvStatementParser);
      assert.equal(detectStatementParser(qif), csvStatementParser);
      assert.equal(removeStatementParser("csv"), false);
      assert.equal(setStatementParserEnabled("csv", false), false);
      assert.equal(statementParsers().at(-1), csvStatementParser);
    } finally {
      removeStatementParser("declining");
      setStatementParserEnabled("ofx", true);
      setStatementParserEnabled("qif", true);
      setStatementParserEnabled("declining", true);
    }

    assert.deepEqual(ids(), ["qif", "ofx", "csv"]);
    const copy = [...statementParsers()];
    copy.pop();
    assert.equal(statementParsers().at(-1), csvStatementParser);
  });

  it("detects QIF, OFX and QFX headers and claims everything else as CSV", () => {
    assert.equal(detectStatementParser(qif), qifStatementParser);
    assert.equal(detectStatementParser(ofx), ofxStatementParser);
    assert.equal(detectStatementParser("<ofx></ofx>").id, "ofx");
    assert.equal(detectStatementParser(csv), csvStatementParser);
    assert.equal(detectStatementParser("").id, "csv");
  });

  it("parseStatement dispatches QIF and OFX and parses everything else as CSV", () => {
    assert.deepEqual(parseStatement(ofx), parseOfx(ofx));
    assert.deepEqual(parseStatement(csv), parseCsv(csv));
    assert.deepEqual(parseRegisteredStatement(csv), parseCsv(csv));
    assert.deepEqual(parseStatement(qif), qifStatementParser.parse(qif));
    assert.equal(parseStatement(qif)[0]?.merchant, "Blue Bottle");
    assert.equal(detectStatementParser(qif).id, "qif");
    assert.deepEqual(parseStatement("not ofx and not qif\nstill,csv"), parseCsv("not ofx and not qif\nstill,csv"));
  });

  it("derives the accept list and format label from enabled adapters", () => {
    assert.equal(statementFormatLabel(), "CSV, OFX, QFX, or QIF");
    assert.equal(statementImportLinkLabel(), "Import a CSV, OFX, QFX, or QIF");
    const accept = statementAccept();
    for (const extension of [".csv", ".ofx", ".qfx", ".qif"]) {
      assert.equal(accept.split(",").includes(extension), true, extension);
    }
    assert.equal(accept.includes("text/csv"), true);
  });

  it("adds a newly registered adapter to accept and the format label", () => {
    const ledger: StatementParser = {
      id: "ledger",
      externalSource: "",
      extensions: [".ledger"],
      label: "Ledger",
      detect: () => false,
      parse: () => [],
    };
    registerStatementParser(ledger);
    try {
      assert.equal(statementAccept().split(",").includes(".ledger"), true);
      assert.equal(statementFormatLabel(), "CSV, Ledger, OFX, QFX, or QIF");
      assert.equal(statementImportLinkLabel(), "Import a CSV, Ledger, OFX, QFX, or QIF");
    } finally {
      removeStatementParser("ledger");
    }
    assert.equal(statementAccept().split(",").includes(".ledger"), false);
    assert.equal(statementFormatLabel(), "CSV, OFX, QFX, or QIF");
  });

  it("keeps OFX FITID and adapter externalSource on parseStatement rows", () => {
    const rows = parseStatement(ofx);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.externalSource, "ofx");
    assert.equal(rows[0]?.externalId, "abc");
    const csvRows = parseStatement(csv);
    assert.equal(csvRows[0]?.externalSource, "");
    assert.equal(csvRows[0]?.externalId, "");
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
  it("dispatches through parseStatement now that paste and upload are on", () => {
    assert.equal(statementParsers().some((parser) => parser.id === "qif"), true);
    assert.deepEqual(parseStatement(qif), qifStatementParser.parse(qif));
    assert.equal(parseQif(qif)[0]?.merchant, "Blue Bottle");
    assert.equal(qifStatementParser.parse(qif)[0]?.merchant, "Blue Bottle");
    assert.equal(qifStatementParser.externalSource, "");
    assert.deepEqual(qifStatementParser.extensions, [".qif"]);
  });

  it("passes the adapter contract for QIF", () => {
    assertStatementParserContract(qifStatementParser, [qif]);
  });

  it("surfaces file errors, row warnings, and the account hint through parseStatementResult", () => {
    const today = "2026-10-31";
    const conflict = "!Type:Bank\nD13/01/2026\nT-1.00\nPDay\n^\nD01/13/2026\nT-1.00\nPMonth\n^\n";
    const rejected = parseStatementResult(conflict, { today });
    assert.equal(rejected.parserId, "qif");
    assert.equal(rejected.rows.length, 0);
    assert.equal(rejected.errors[0]?.code, "conflicting-date-order");
    assert.deepEqual(rejected.errors[0]?.lines, [2, 6]);
    assert.match(rejected.errors[0]?.message ?? "", /line 2 and line 6/);

    const flagged = parseStatementResult("!Type:Bank\nD02/30/2026\nPBadDay\n^\n", { today });
    assert.equal(flagged.rows.length, 1);
    assert.ok(flagged.rows[0]?.warnings?.includes("invalid date"));
    assert.ok(flagged.rows[0]?.warnings?.includes("missing amount"));

    const split = parseStatementResult(
      "!Type:Bank\nD01/15/2026\nT-100.00\nPStore\nSGroceries\nEfood\n$-60.00\nSHousehold\n$-40.00\n^\n",
      { today },
    );
    assert.match(split.rows[0]?.warnings?.[0] ?? "", /split detail not imported/);
    assert.match(split.rows[0]?.warnings?.[0] ?? "", /5 lines/);

    const opening =
      "!Type:Bank\nD01/01/2026\nT100.00\nPOpening Balance\nL[Checking]\n^\nD01/02/2026\nT-4.00\nPStore\n^\n";
    const hinted = parseStatementResult(opening, { today });
    assert.equal(hinted.accountHint, "Checking");
    assert.ok(hinted.warnings.includes("Opening Balance skipped"));
    assert.equal(hinted.rows.length, 1);

    const mixed =
      "!Type:Invst\nD01/01/2026\nT100.00\nPAAPL\n^\n!Type:Bank\nD01/02/2026\nT-4.00\nPStore\n^\n";
    const skipped = parseStatementResult(mixed, { today });
    assert.ok(skipped.warnings.includes("skipped !Type:Invst"));
    assert.equal(skipped.rows[0]?.merchant, "Store");

    const three = parseStatementResult("!Type:Bank\nD01/02/026\nT-1.00\nPShortYear\n^\n", { today });
    assert.ok(three.rows[0]?.warnings?.includes("3-digit year"));
  });
});

describe("statement import review", () => {
  const today = "2026-10-31";

  it("lets a QIF paste or upload reach review with warnings, and blocks a conflicting file", () => {
    const paste = statementImportReview(qif, { today });
    assert.equal(paste.parserId, "qif");
    assert.equal(paste.canReview, true);
    assert.equal(paste.rows[0]?.merchant, "Blue Bottle");

    const upload = statementImportReview(`\uFEFF${qif}`, { today });
    assert.equal(upload.canReview, true);
    assert.equal(upload.parserId, "qif");

    const conflict = statementImportReview(
      "!Type:Bank\nD13/01/2026\nT-1.00\nPDay\n^\nD01/13/2026\nT-1.00\nPMonth\n^\n",
      { today },
    );
    assert.equal(conflict.canReview, false);
    assert.equal(conflict.rows.length, 0);
    assert.deepEqual(conflict.errors[0]?.lines, [2, 6]);
    assert.match(conflict.errors[0]?.message ?? "", /line 2 and line 6/);

    const warned = statementImportReview(
      "!Type:Invst\nD01/01/2026\nT1.00\nPAAPL\n^\n!Type:Bank\nD01/01/2026\nT100.00\nPOpening Balance\nL[Checking]\n^\nD02/30/2026\nPBad\n^\nD01/15/2026\nT-10.00\nPStore\nSFood\n$-10.00\n^\n",
      { today },
    );
    assert.equal(warned.canReview, true);
    assert.equal(warned.accountHint, "Checking");
    assert.ok(warned.warnings.includes("skipped !Type:Invst"));
    assert.ok(warned.warnings.includes("Opening Balance skipped"));
    assert.ok(warned.rows.some((row) => row.warnings?.includes("invalid date")));
    assert.ok(warned.rows.some((row) => row.warnings?.includes("missing amount")));
    assert.ok(warned.rows.some((row) => row.warnings?.some((warning) => warning.startsWith("split detail not imported"))));
  });

  it("still reviews a CSV paste that is neither OFX nor QIF", () => {
    const review = statementImportReview(csv);
    assert.equal(review.parserId, "csv");
    assert.equal(review.canReview, true);
    assert.equal(review.rows.length, 1);
    assert.equal(review.errors.length, 0);
  });
});
