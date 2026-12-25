import { parseRegisteredStatementFile } from "./registry.ts";
import type { ImportRow, StatementParseIssue, StatementParseOptions } from "./types.ts";

/**
 * What the import modal and review screen show for a paste or upload.
 * File-level errors stage zero rows so a rejected QIF cannot be imported blindly.
 */
export type StatementImportReview = {
  parserId: string;
  rows: ImportRow[];
  errors: StatementParseIssue[];
  warnings: string[];
  accountHint?: string;
  canReview: boolean;
};

export function statementImportReview(
  text: string,
  options?: StatementParseOptions,
): StatementImportReview {
  const parsed = parseRegisteredStatementFile(text, options);
  const blocked = parsed.errors.length > 0;
  const review: StatementImportReview = {
    parserId: parsed.parserId,
    rows: blocked ? [] : parsed.rows,
    errors: parsed.errors,
    warnings: parsed.warnings,
    canReview: !blocked && parsed.rows.length > 0,
  };
  if (parsed.accountHint) review.accountHint = parsed.accountHint;
  return review;
}
