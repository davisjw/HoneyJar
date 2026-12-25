import { csvStatementParser } from "./csv.ts";
import { ofxStatementParser } from "./ofx.ts";
import { qifStatementParser } from "./qif.ts";
import type { ImportRow, StatementParseOptions, StatementParser } from "./types.ts";

const CSV_ID = csvStatementParser.id;

/**
 * Adapters tried before CSV, in registration order. CSV is not stored here.
 * `statementParsers` appends the frozen CSV adapter last, and parse uses the
 * first `detect` hit. CSV's catch-all makes that hit total.
 *
 * QIF is registered first so a leading `!Type:` stays more specific than an
 * OFX header, then disabled until HJ-025 turns paste and upload on together.
 */
const registered: StatementParser[] = [qifStatementParser, ofxStatementParser];
const disabled = new Set<string>([qifStatementParser.id]);

/** Active adapters. CSV is built in, always enabled, and always last. */
export function statementParsers(): readonly StatementParser[] {
  const active = registered.filter((parser) => parser.id !== CSV_ID && !disabled.has(parser.id));
  return Object.freeze([...active, csvStatementParser]);
}

/**
 * Register an adapter ahead of CSV. The same id replaces its previous slot.
 * A CSV id is ignored so the built-in adapter cannot be swapped out.
 */
export function registerStatementParser(parser: StatementParser): void {
  if (parser.id === CSV_ID) return;
  const index = registered.findIndex((item) => item.id === parser.id);
  if (index >= 0) registered[index] = parser;
  else registered.push(parser);
}

/**
 * Drop an adapter by id. CSV is built in and cannot be removed.
 * @returns whether an adapter was removed
 */
export function removeStatementParser(id: string): boolean {
  if (id === CSV_ID) return false;
  const index = registered.findIndex((item) => item.id === id);
  if (index < 0) return false;
  registered.splice(index, 1);
  disabled.delete(id);
  return true;
}

/**
 * Turn an adapter on or off. CSV stays enabled.
 * @returns whether the call was accepted
 */
export function setStatementParserEnabled(id: string, enabled: boolean): boolean {
  if (id === CSV_ID) return false;
  if (enabled) disabled.delete(id);
  else disabled.add(id);
  return true;
}

/**
 * The first adapter whose `detect` accepts the text.
 * CSV is last and its `detect` is always true, so this always resolves.
 */
export function detectStatementParser(text: string): StatementParser {
  for (const parser of statementParsers()) {
    if (parser.detect(text)) return parser;
  }
  throw new Error("statement parser registry has no adapter");
}

/**
 * Parse with the registry. This is what `parseStatement` calls, so adding
 * a format means registering an adapter and not editing that function.
 */
export function parseRegisteredStatement(
  text: string,
  options?: StatementParseOptions,
): ImportRow[] {
  return detectStatementParser(text).parse(text, options);
}
