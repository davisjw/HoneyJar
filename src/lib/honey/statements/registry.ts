import { csvStatementParser } from "./csv.ts";
import { ofxStatementParser } from "./ofx.ts";
import { qifStatementParser } from "./qif.ts";
import type {
  ImportRow,
  StatementFileParse,
  StatementParseOptions,
  StatementParseResult,
  StatementParser,
} from "./types.ts";

const CSV_ID = csvStatementParser.id;

/** MIME types the file picker already offered, keyed by adapter extension. */
const MIME_FOR_EXTENSION: Record<string, readonly string[]> = {
  ".csv": ["text/csv"],
  ".ofx": ["application/x-ofx"],
  ".qfx": ["application/vnd.intu.qfx"],
};

/**
 * Adapters tried before CSV, in registration order. CSV is not stored here.
 * `statementParsers` appends the frozen CSV adapter last, and parse uses the
 * first `detect` hit. CSV's catch-all makes that hit total.
 *
 * QIF is registered first so a leading `!Type:` stays more specific than an
 * OFX header. HJ-025 turns paste and upload on together.
 */
const registered: StatementParser[] = [qifStatementParser, ofxStatementParser];
const disabled = new Set<string>();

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
  const parser = detectStatementParser(text);
  return parser.parse(text, options).map((row) => ({
    ...row,
    externalSource: row.externalSource ?? parser.externalSource,
  }));
}

function wrapParse(parser: StatementParser, text: string, options?: StatementParseOptions): StatementFileParse {
  if (parser.parseFile) return parser.parseFile(text, options);
  return { rows: parser.parse(text, options), errors: [], warnings: [] };
}

/**
 * Full registry parse for import review: rows, file errors, file warnings,
 * per-row flags, and the account hint.
 */
export function parseRegisteredStatementFile(
  text: string,
  options?: StatementParseOptions,
): StatementParseResult {
  const parser = detectStatementParser(text);
  const parsed = wrapParse(parser, text, options);
  const result: StatementParseResult = {
    parserId: parser.id,
    rows: parsed.rows.map((row) => ({
      ...row,
      externalSource: row.externalSource ?? parser.externalSource,
    })),
    errors: parsed.errors,
    warnings: parsed.warnings,
  };
  if (parsed.accountHint) result.accountHint = parsed.accountHint;
  return result;
}

/** CSV first, then the other enabled adapters. */
function displayParsers(): StatementParser[] {
  const parsers = statementParsers();
  return [...parsers.filter((parser) => parser.id === CSV_ID), ...parsers.filter((parser) => parser.id !== CSV_ID)];
}

function csvFirst(values: string[]): string[] {
  const csv = values.filter((value) => value === "CSV" || value === ".csv");
  const rest = values.filter((value) => value !== "CSV" && value !== ".csv").sort((a, b) => a.localeCompare(b));
  return [...csv, ...rest];
}

function uniquePush(list: string[], value: string): void {
  if (value && !list.includes(value)) list.push(value);
}

/** File-picker extensions from every enabled adapter, CSV first. */
export function statementExtensions(): string[] {
  const extensions: string[] = [];
  for (const parser of displayParsers()) {
    for (const extension of parser.extensions) uniquePush(extensions, extension.toLowerCase());
  }
  return csvFirst(extensions);
}

/**
 * `accept` attribute for the statement file input, derived from the registry.
 * Known MIME types stay on the list so the previous CSV/OFX/QFX picker still matches.
 */
export function statementAccept(): string {
  const parts = statementExtensions();
  for (const extension of parts) {
    for (const mime of MIME_FOR_EXTENSION[extension] ?? []) uniquePush(parts, mime);
  }
  return parts.join(",");
}

/**
 * Human-readable format names from enabled adapters.
 * `OFX/QFX` expands to `OFX` and `QFX`. CSV stays first.
 */
export function statementFormatNames(): string[] {
  const names: string[] = [];
  for (const parser of displayParsers()) {
    for (const part of parser.label.split("/")) uniquePush(names, part.trim());
  }
  return csvFirst(names);
}

function joinOr(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} or ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, or ${names.at(-1)}`;
}

/** Label such as `CSV, OFX, QFX, or QIF`, derived from enabled adapters. */
export function statementFormatLabel(): string {
  return joinOr(statementFormatNames());
}

/** Accounts-page link copy, derived from the same format label. */
export function statementImportLinkLabel(): string {
  return `Import a ${statementFormatLabel()}`;
}
