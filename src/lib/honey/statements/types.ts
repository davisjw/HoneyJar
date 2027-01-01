/**
 * One imported statement line. Every adapter returns this shape.
 *
 * Money is integer cents (negative means money out). Dates are `YYYY-MM-DD`.
 * `merchant` and `memo` are plain text.
 *
 * Optional fields stay off the object when the format has nothing to say:
 * - `checkNumber` is OFX `CHECKNUM` or QIF `N`.
 * - `externalSource` is the adapter source stored later as
 *   `transactions.external_source` (`"ofx"` for OFX and QFX, `""` for CSV and QIF).
 * - `externalId` is the bank id (OFX `FITID`), trimmed and at most 255 characters.
 *   QIF has none, so it is `""`.
 * - `warnings` are review notes. QIF splits use `"split detail not imported"`.
 * - `tags` is where a QIF `/Class` lands. The parser does not create categories.
 * - `transferAccount` is the name inside a QIF `[Account]` category. Matching
 *   it to a HoneyJar account happens later; this parser only names it.
 * - `categoryHint` is other QIF `L` text (`Parent:Sub` kept whole). It is not
 *   a category id, and nothing is created from it.
 */
export type ImportRow = {
  postedOn: string;
  amountCents: number;
  merchant: string;
  memo: string;
  checkNumber?: string;
  externalSource?: string;
  externalId?: string;
  warnings?: string[];
  tags?: string[];
  transferAccount?: string;
  categoryHint?: string;
};

/**
 * Options every adapter accepts. Adapters ignore keys they do not use.
 *
 * `dateOrder` forces QIF day/month order. Omit it and the QIF adapter
 * decides once per file, defaulting to month/day when every date is ambiguous.
 * `today` is the ISO date used for the two-digit year pivot and the
 * "more than a year ahead" warning. It defaults to the real current day.
 */
export type StatementParseOptions = {
  dateOrder?: "mdy" | "dmy";
  today?: string;
};

/**
 * File-level parse issue. QIF uses `conflicting-date-order` and names both
 * line numbers so review can refuse a mixed-order file.
 */
export type StatementParseIssue = {
  code: string;
  message: string;
  lines?: readonly number[];
};

/**
 * Full parse for the import review screen. `parse` stays the contract-valid
 * row list; this keeps file errors, file warnings, flagged rows, and the
 * account hint.
 */
export type StatementFileParse = {
  rows: ImportRow[];
  errors: StatementParseIssue[];
  warnings: string[];
  accountHint?: string;
};

/** `StatementFileParse` plus the adapter that claimed the text. */
export type StatementParseResult = StatementFileParse & {
  parserId: string;
};

/**
 * A pure statement adapter. No I/O, no network, and `detect` / `parse`
 * must not throw on arbitrary text.
 *
 * Register a new format in `registry.ts`. `parseStatement` dispatches
 * through that list, so the new format does not edit `parseStatement`,
 * `txn.import`, or dedupe. The import modal's accept list and labels
 * come from the same enabled adapters.
 */
export interface StatementParser {
  readonly id: string;
  /** Value stored later as `transactions.external_source`. `""` when the format has no bank id. */
  readonly externalSource: string;
  /** File suffixes, including the dot, such as `.ofx`. */
  readonly extensions: readonly string[];
  /** Short name for a file picker. Slash-separated names such as `OFX/QFX` expand in the format label. */
  readonly label: string;
  detect(text: string): boolean;
  parse(text: string, options?: StatementParseOptions): ImportRow[];
  /**
   * Optional richer parse. When omitted, the registry wraps `parse` with
   * empty errors and warnings.
   */
  parseFile?(text: string, options?: StatementParseOptions): StatementFileParse;
}
