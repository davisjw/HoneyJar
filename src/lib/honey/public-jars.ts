import type { Sql } from "@/lib/db";
import type { Account, Bill, Txn } from "./types.ts";
import { pagePublicTransactions } from "./public-txn.ts";
import { ensureJars } from "./seed.ts";

/**
 * Public jar list (HJ-037).
 *
 * `GET /jars` and `GET /jars?id=` read ledger metadata with SQL and page
 * transactions through `pagePublicTransactions`. This module does not call
 * `loadWorkspace`.
 */

export type PublicJar = {
  id: string;
  name: string;
  kind: string;
  taxForm: string;
  activity: string;
  archived: boolean;
  accounts: Account[];
  bills?: Bill[];
  transactions?: Txn[];
  nextCursor?: string | null;
};

export type PublicJarListOk = { ok: true; jars: PublicJar[] };
export type PublicJarListErr = { ok: false; status: 400; error: string };
export type PublicJarListResult = PublicJarListOk | PublicJarListErr;

function num(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function mapAccount(row: Record<string, unknown>): Account {
  return {
    id: String(row.id),
    name: String(row.name),
    institution: String(row.institution ?? ""),
    kind: String(row.kind),
    mask: String(row.mask ?? ""),
    balanceCents: num(row.balance_cents),
    limitCents: row.limit_cents == null ? null : num(row.limit_cents),
    aprBps: row.apr_bps == null ? null : num(row.apr_bps),
    connected: Boolean(row.connected),
    archived: Boolean(row.archived),
    openedOn: row.opened_on ? String(row.opened_on).slice(0, 10) : null,
    customJson: String(row.custom_json ?? "[]"),
  };
}

function mapBill(row: Record<string, unknown>): Bill {
  return {
    id: String(row.id),
    name: String(row.name),
    payee: String(row.payee ?? ""),
    kind: String(row.kind ?? "bill"),
    direction: String(row.direction ?? "out"),
    categoryId: row.category_id ? String(row.category_id) : null,
    accountId: row.account_id ? String(row.account_id) : null,
    debtAccountId: row.debt_account_id ? String(row.debt_account_id) : null,
    amountCents: num(row.amount_cents),
    principalCents: row.principal_cents == null ? null : num(row.principal_cents),
    cadence: String(row.cadence ?? "monthly"),
    nextDue: String(row.next_due).slice(0, 10),
    autopay: Boolean(row.autopay),
    status: String(row.status ?? "active"),
    variable: Boolean(row.variable),
    notes: String(row.notes ?? ""),
    url: String(row.url ?? ""),
    personId: row.person_id ? String(row.person_id) : null,
    meterId: row.meter_id ? String(row.meter_id) : null,
    flatPay: Boolean(row.flat_pay),
  };
}

function jarKind(value: unknown): string {
  const kind = String(value);
  if (kind === "personal" || kind === "property") return kind;
  return "business";
}

function jarTaxForm(kind: string, value: unknown): string {
  if (kind === "personal") return "";
  const form = String(value || "C").toUpperCase();
  return form === "E" || form === "F" ? form : "C";
}

async function ensureJarRows(sql: Sql, userId: string) {
  await sql.query(`insert into profiles (user_id) values ($1) on conflict do nothing`, [userId]);
  await ensureJars(sql, userId);
}

export async function listPublicJars(
  sql: Sql,
  userId: string,
  input: URLSearchParams,
): Promise<PublicJarListResult> {
  await ensureJarRows(sql, userId);
  const id = (input.get("id") ?? "").trim();
  const ledgers = await sql.query<Record<string, unknown>>(
    `select id, name, kind, tax_form, activity, archived
     from ledgers where user_id = $1 order by sort, name`,
    [userId],
  );
  const accounts = await sql.query<Record<string, unknown>>(
    `select * from accounts where user_id = $1 order by name`,
    [userId],
  );

  const jars: PublicJar[] = [];
  for (const row of ledgers) {
    const ledgerId = String(row.id);
    const kind = jarKind(row.kind);
    const jar: PublicJar = {
      id: ledgerId,
      name: String(row.name),
      kind,
      taxForm: jarTaxForm(kind, row.tax_form),
      activity: String(row.activity ?? ""),
      archived: Boolean(row.archived),
      accounts: accounts.filter((account) => String(account.ledger_id) === ledgerId).map(mapAccount),
    };
    if (!id || ledgerId !== id) {
      jars.push(jar);
      continue;
    }
    const bills = await sql.query<Record<string, unknown>>(
      `select * from bills where user_id = $1 and ledger_id = $2 order by next_due`,
      [userId, ledgerId],
    );
    const page = await pagePublicTransactions(sql, userId, input, ledgerId, "jars");
    if (!page.ok) return page;
    jars.push({
      ...jar,
      bills: bills.map(mapBill),
      transactions: page.transactions,
      nextCursor: page.nextCursor,
    });
  }
  return { ok: true, jars };
}
