import { clipExternalId } from "./external-id.ts";

/** How much of a bank id the review note shows before it ellipsizes. */
export const BANK_ID_NOTE_MAX = 32;

export type BankIdRow = {
  key: string;
  accountId: string;
  externalSource?: string;
  externalId?: string;
};

export type ExistingBankId = {
  accountId: string;
  externalSource: string;
  externalId: string;
};

/** Trim and cap a bank id the same way import persistence does. */
export function normalizeBankId(value: unknown): string {
  return clipExternalId(String(value ?? "").trim());
}

/** Adapter source stored on the row. Empty when the format has no bank id. */
export function normalizeBankSource(value: unknown): string {
  return String(value ?? "").trim().slice(0, 40);
}

/** `(account, external_source, external_id)` — the unique-index key without the household. */
export function bankIdKey(accountId: string, externalSource: string, externalId: string): string {
  return `${accountId}\u001f${externalSource}\u001f${externalId}`;
}

/** Review note for an exact bank-id hit. Long ids are clipped without splitting a surrogate pair. */
export function alreadyImportedNote(externalId: string): string {
  const id = normalizeBankId(externalId);
  const shown = id.length <= BANK_ID_NOTE_MAX ? id : `${clipExternalId(id, BANK_ID_NOTE_MAX)}…`;
  return `Already imported (bank ID ${shown})`;
}

/**
 * Exact bank-id hits for import review.
 *
 * Order: existing transactions first, then a later duplicate of an earlier
 * batch row. Empty ids are left unmatched so fuzzy `importMatches` can run.
 * The source is whatever the adapter declared on the row.
 */
export function exactBankIdHits(rows: BankIdRow[], existing: ExistingBankId[]): Map<string, string> {
  const seenExisting = new Set<string>();
  for (const row of existing) {
    const externalId = normalizeBankId(row.externalId);
    if (!externalId || !row.accountId) continue;
    seenExisting.add(bankIdKey(row.accountId, normalizeBankSource(row.externalSource), externalId));
  }

  const seenBatch = new Set<string>();
  const hits = new Map<string, string>();
  for (const row of rows) {
    const externalId = normalizeBankId(row.externalId);
    if (!externalId || !row.accountId || !row.key) continue;
    const key = bankIdKey(row.accountId, normalizeBankSource(row.externalSource), externalId);
    if (seenExisting.has(key) || seenBatch.has(key)) {
      hits.set(row.key, alreadyImportedNote(externalId));
    }
    seenBatch.add(key);
  }
  return hits;
}
