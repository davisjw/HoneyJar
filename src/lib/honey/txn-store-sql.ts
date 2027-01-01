import { parseTags } from "./calc.ts";
import type { Txn } from "./types.ts";
import { packedTagsSql } from "./txn-tags-sql.ts";
import type { TransactionPage, TransactionStore } from "./txn-store.ts";

/**
 * SQL `TransactionStore` for Postgres and PGLite (HJ-034).
 *
 * One statement does the filters and the keyset page. Callers pass a query
 * runner (`getSql()` in the app, PGLite or `pg` in tests). This module does
 * not call `loadWorkspace` and does not serve HTTP or MCP.
 *
 * Order is `posted_on DESC, id COLLATE "C" DESC`. The keyset predicate uses
 * the same collation, so a newer row inserted after a page cannot shift older
 * rows onto a later page or drop them. `last` is the last returned row when
 * another row remains. The store does not mint cursors.
 *
 * `categoryId: "uncategorized"` and `personId: "household"` match a null or
 * blank column. `mapTxn` turns those into null before the register sees them.
 * Tag matches go through `packedTagsSql`, including the guard for legacy `''`
 * and comma-separated tag text.
 */

export type TransactionSql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

type DbTxn = {
  id: string;
  account_id: string;
  category_id: string | null;
  posted_on: string;
  amount_cents: unknown;
  merchant: string | null;
  memo: string | null;
  pending: boolean | null;
  tax_schedule: string | null;
  tax_line: string | null;
  reviewed: boolean | null;
  source: string | null;
  person_id: string | null;
  tags: unknown;
  external_source: string | null;
  external_id: string | null;
};

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** Same field rules as `mapTxn` in `data.server.ts`. */
function mapRow(row: DbTxn): Txn {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    categoryId: row.category_id ? String(row.category_id) : null,
    postedOn: String(row.posted_on).slice(0, 10),
    amountCents: num(row.amount_cents),
    merchant: String(row.merchant ?? ""),
    memo: String(row.memo ?? ""),
    pending: Boolean(row.pending),
    taxSchedule: String(row.tax_schedule ?? ""),
    taxLine: String(row.tax_line ?? ""),
    reviewed: Boolean(row.reviewed),
    source: String(row.source ?? "manual"),
    personId: row.person_id ? String(row.person_id) : null,
    tags: parseTags(row.tags),
    externalSource: row.external_source == null ? "" : String(row.external_source),
    externalId: row.external_id == null ? "" : String(row.external_id),
  };
}

const PAGE_SQL_HEAD = `
select
  id,
  account_id,
  category_id,
  posted_on::text as posted_on,
  amount_cents,
  merchant,
  memo,
  pending,
  tax_schedule,
  tax_line,
  reviewed,
  source,
  person_id,
  tags,
  external_source,
  external_id
from transactions
`.trim();

export async function lookupPersonalLedgerId(
  sql: TransactionSql,
  userId: string,
): Promise<string | null> {
  const rows = await sql.query<{ id: string }>(
    `select id from ledgers
     where user_id = $1 and kind = 'personal'
     order by archived asc, sort, name, id
     limit 1`,
    [userId],
  );
  return rows[0]?.id ? String(rows[0].id) : null;
}

export function sqlTransactionStore(
  sql: TransactionSql,
  scope?: { ledgerId?: string },
): TransactionStore<Txn> {
  return {
    async page(userId, query): Promise<TransactionPage<Txn>> {
      const params: unknown[] = [userId];
      const where = ["user_id = $1"];
      const bind = (value: unknown): number => {
        params.push(value);
        return params.length;
      };

      if (scope?.ledgerId) {
        const slot = bind(scope.ledgerId);
        where.push(`ledger_id = $${slot}`);
      }

      if (query.from) {
        const slot = bind(query.from);
        where.push(`posted_on >= $${slot}::date`);
      }
      if (query.to) {
        const slot = bind(query.to);
        where.push(`posted_on <= $${slot}::date`);
      }
      if (query.accountId) {
        const slot = bind(query.accountId);
        where.push(`account_id = $${slot}`);
      }
      if (query.categoryId === "uncategorized") {
        where.push("(category_id is null or category_id = '')");
      } else if (query.categoryId) {
        const slot = bind(query.categoryId);
        where.push(`category_id = $${slot}`);
      }
      if (query.personId === "household") {
        where.push("(person_id is null or person_id = '')");
      } else if (query.personId) {
        const slot = bind(query.personId);
        where.push(`person_id = $${slot}`);
      }
      if (query.source) {
        const slot = bind(query.source);
        where.push(`source = $${slot}`);
      }
      if (query.after) {
        const posted = bind(query.after.postedOn);
        const id = bind(query.after.id);
        where.push(
          `(posted_on < $${posted}::date or (posted_on = $${posted}::date and id collate "C" < $${id} collate "C"))`,
        );
      }

      const tags = packedTagsSql(query.tags, { column: "tags", paramStart: params.length + 1 });
      if (tags.params.length) {
        where.push(`(${tags.sql})`);
        params.push(...tags.params);
      }

      const limit = bind(query.limit + 1);
      const text = [
        PAGE_SQL_HEAD,
        `where ${where.join(" and ")}`,
        `order by posted_on desc, id collate "C" desc`,
        `limit $${limit}`,
      ].join("\n");
      const found = await sql.query<DbTxn>(text, params);
      const rows = found.slice(0, query.limit).map(mapRow);
      const tail = rows[rows.length - 1];
      const last =
        tail && found.length > query.limit ? { postedOn: tail.postedOn, id: tail.id } : null;
      return { rows, last };
    },
  };
}
