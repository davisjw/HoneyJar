import type { Txn } from "./types.ts";
import { decodeTxnCursor, encodeTxnCursor } from "./txn-cursor.ts";
import {
  canonicalTransactionFilters,
  normalizeTransactionQuery,
  type TransactionQuery,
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
 *
 * The cursor hash includes `ledgerId` and the endpoint (`transactions` or
 * `jars`). Replaying a `/jars?id=A` cursor on another jar or on
 * `/transactions` is `cursor_mismatch`.
 */

export type PublicTxnEndpoint = "transactions" | "jars";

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

/** Canonical filters plus the jar and endpoint that minted the page. */
export function scopedCursorFilters(
  query: TransactionQuery,
  ledgerId: string,
  endpoint: PublicTxnEndpoint,
): string {
  return JSON.stringify({
    endpoint,
    filters: JSON.parse(canonicalTransactionFilters(query)) as Record<string, unknown>,
    ledgerId,
  });
}

function readCursor(input: URLSearchParams): string | null {
  const raw = input.get("cursor");
  if (raw == null || raw === "") return null;
  return raw;
}

export async function pagePublicTransactions(
  sql: TransactionSql,
  userId: string,
  input: URLSearchParams,
  ledgerId: string | null,
  endpoint: PublicTxnEndpoint,
): Promise<PublicTxnPageResult> {
  if (categoryNone(input)) {
    return { ok: false, status: 400, error: "invalid_filter" };
  }
  const filtersOnly = new URLSearchParams(input);
  filtersOnly.delete("cursor");
  const parsed = normalizeTransactionQuery(filtersOnly);
  if (!parsed.ok) return parsed;
  if (!ledgerId) return { ok: true, transactions: [], nextCursor: null };

  const scope = scopedCursorFilters(parsed.query, ledgerId, endpoint);
  const cursor = readCursor(input);
  if (cursor) {
    const decoded = decodeTxnCursor(cursor, scope);
    if (!decoded.ok) return { ok: false, status: 400, error: "cursor_mismatch" };
    parsed.query.after = { postedOn: decoded.postedOn, id: decoded.id };
  }

  const store = sqlTransactionStore(sql, { ledgerId });
  const page = await store.page(userId, parsed.query);
  const nextCursor = page.last ? encodeTxnCursor(page.last, scope) : null;
  return { ok: true, transactions: page.rows, nextCursor };
}

export async function pagePersonalTransactions(
  sql: TransactionSql,
  userId: string,
  input: URLSearchParams,
): Promise<PublicTxnPageResult> {
  const ledgerId = await lookupPersonalLedgerId(sql, userId);
  return pagePublicTransactions(sql, userId, input, ledgerId, "transactions");
}
