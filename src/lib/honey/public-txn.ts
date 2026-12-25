import type { Txn } from "./types.ts";
import { encodeTxnCursor } from "./txn-cursor.ts";
import {
  canonicalTransactionFilters,
  normalizeTransactionQuery,
} from "./txn-query.ts";
import {
  lookupPersonalLedgerId,
  sqlTransactionStore,
  type TransactionSql,
} from "./txn-store-sql.ts";

/**
 * HTTP transaction page (HJ-035).
 *
 * Handlers parse query strings here, then call `sqlTransactionStore`. This
 * module does not load the workspace and does not embed page SQL. `GET
 * /transactions` scopes to the personal jar so page 1 stays the personal book.
 */

export type PublicTxnPageOk = {
  ok: true;
  transactions: Txn[];
  nextCursor: string | null;
};

export type PublicTxnPageErr = {
  ok: false;
  status: 400;
  error: string;
};

export type PublicTxnPageResult = PublicTxnPageOk | PublicTxnPageErr;

function categoryNone(input: URLSearchParams): boolean {
  const raw = input.get("categoryId");
  return raw != null && raw.trim() === "none";
}

export async function pagePublicTransactions(
  sql: TransactionSql,
  userId: string,
  input: URLSearchParams,
  ledgerId: string | null,
): Promise<PublicTxnPageResult> {
  if (categoryNone(input)) {
    return { ok: false, status: 400, error: "invalid_filter" };
  }
  const parsed = normalizeTransactionQuery(input);
  if (!parsed.ok) return parsed;
  if (!ledgerId) return { ok: true, transactions: [], nextCursor: null };

  const store = sqlTransactionStore(sql, { ledgerId });
  const page = await store.page(userId, parsed.query);
  const nextCursor = page.last
    ? encodeTxnCursor(page.last, canonicalTransactionFilters(parsed.query))
    : null;
  return { ok: true, transactions: page.rows, nextCursor };
}

export async function pagePersonalTransactions(
  sql: TransactionSql,
  userId: string,
  input: URLSearchParams,
): Promise<PublicTxnPageResult> {
  const ledgerId = await lookupPersonalLedgerId(sql, userId);
  return pagePublicTransactions(sql, userId, input, ledgerId);
}
