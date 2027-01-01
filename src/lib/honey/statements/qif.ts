import type { ImportRow, StatementParseOptions, StatementParser } from "./types.ts";

const SUPPORTED = new Set(["bank", "ccard", "cash", "oth a", "oth l"]);

type RawDate = { a: number; b: number; yearText: string; apostrophe: boolean };

type Rec = {
  date: RawDate | null;
  dateRaw: string;
  dateLine: number;
  amountT: string | null;
  amountU: string | null;
  payee: string;
  memo: string;
  check: string;
  category: string;
  split: boolean;
  splitNames: string[];
  splitLines: number;
  startLine: number;
};

export type QifFileError = {
  code: "conflicting-date-order";
  message: string;
  lines: [number, number];
};

export type QifParseResult = {
  rows: ImportRow[];
  errors: QifFileError[];
  warnings: string[];
  accountHint?: string;
};

function emptyRec(startLine: number): Rec {
  return {
    date: null,
    dateRaw: "",
    dateLine: 0,
    amountT: null,
    amountU: null,
    payee: "",
    memo: "",
    check: "",
    category: "",
    split: false,
    splitNames: [],
    splitLines: 0,
    startLine,
  };
}

function linesOf(text: string): string[] {
  let src = text;
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const code = src.charCodeAt(i);
    if (code !== 10 && code !== 13) continue;
    lines.push(src.slice(start, i));
    if (code === 13 && src.charCodeAt(i + 1) === 10) i += 1;
    start = i + 1;
  }
  if (start < src.length) lines.push(src.slice(start));
  return lines;
}

function bangHeader(line: string): { name: string; value: string } | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("!")) return null;
  const rest = trimmed.slice(1);
  const colon = rest.indexOf(":");
  if (colon < 0) return { name: rest.trim().toLowerCase().replace(/\s+/g, " "), value: "" };
  return {
    name: rest.slice(0, colon).trim().toLowerCase().replace(/\s+/g, " "),
    value: rest.slice(colon + 1).trim(),
  };
}

function typeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function readDate(raw: string): RawDate | null {
  let i = 0;
  const skipSpace = () => {
    while (i < raw.length && (raw[i] === " " || raw[i] === "\t")) i += 1;
  };
  const readDigits = (): string | null => {
    skipSpace();
    const start = i;
    while (i < raw.length && raw[i]! >= "0" && raw[i]! <= "9") i += 1;
    if (i === start || i - start > 4) return null;
    return raw.slice(start, i);
  };
  const first = readDigits();
  if (!first) return null;
  skipSpace();
  const sep1 = raw[i];
  if (sep1 !== "/" && sep1 !== "-" && sep1 !== "." && sep1 !== "'") return null;
  i += 1;
  const second = readDigits();
  if (!second) return null;
  skipSpace();
  const sep2 = raw[i];
  if (sep2 !== "/" && sep2 !== "-" && sep2 !== "." && sep2 !== "'") return null;
  const apostrophe = sep2 === "'";
  i += 1;
  const yearText = readDigits();
  if (!yearText) return null;
  skipSpace();
  if (i !== raw.length) return null;
  return { a: Number(first), b: Number(second), yearText, apostrophe };
}

function localIso(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function todayIso(options?: StatementParseOptions): string {
  const given = options?.today?.trim() ?? "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(given)) return given;
  return localIso(new Date());
}

function expandYear(
  yearText: string,
  apostrophe: boolean,
  today: string,
  fileHasApostrophe: boolean,
): number | null {
  if (!/^\d{1,4}$/.test(yearText) || yearText.length === 3) return null;
  const year = Number(yearText);
  if (yearText.length === 4) return year;
  if (apostrophe) return 2000 + year;
  if (fileHasApostrophe) return 1900 + year;
  const currentYy = Number(today.slice(2, 4));
  return (year <= currentYy + 1 ? 2000 : 1900) + year;
}

function toIso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day)
    return null;
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

function plusOneYear(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${String((year ?? 0) + 1).padStart(4, "0")}-${String(month ?? 1).padStart(2, "0")}-${String(day ?? 1).padStart(2, "0")}`;
}

function fileOrder(dates: { date: RawDate; line: number; year: number }[]): {
  order: "mdy" | "dmy" | "conflict";
  lines?: [number, number];
} {
  let dayFirstLine = 0;
  let monthFirstLine = 0;
  for (const item of dates) {
    const monthDay = toIso(item.year, item.date.a, item.date.b) !== null;
    const dayMonth = toIso(item.year, item.date.b, item.date.a) !== null;
    if (dayMonth && !monthDay && !dayFirstLine) dayFirstLine = item.line;
    if (monthDay && !dayMonth && !monthFirstLine) monthFirstLine = item.line;
  }
  if (dayFirstLine && monthFirstLine) {
    return {
      order: "conflict",
      lines: [Math.min(dayFirstLine, monthFirstLine), Math.max(dayFirstLine, monthFirstLine)],
    };
  }
  if (dayFirstLine) return { order: "dmy" };
  return { order: "mdy" };
}

function readCategory(value: string): {
  transferAccount?: string;
  categoryHint?: string;
  tags?: string[];
  ignoredSecond?: string;
} {
  const pipe = value.indexOf("|");
  const primary = (pipe >= 0 ? value.slice(0, pipe) : value).trim();
  const ignoredSecond = pipe >= 0 ? value.slice(pipe + 1).trim() : "";
  const bracket = primary.startsWith("[") ? primary.indexOf("]") : -1;
  if (bracket > 0) {
    const name = primary.slice(1, bracket).trim();
    const rest = primary.slice(bracket + 1).trim();
    const klass = rest.startsWith("/") ? rest.slice(1).trim() : "";
    const tags = klass ? [klass] : undefined;
    if (name) return { transferAccount: name, tags, ignoredSecond: ignoredSecond || undefined };
    return { tags, ignoredSecond: ignoredSecond || undefined };
  }
  const slash = primary.indexOf("/");
  const head = (slash >= 0 ? primary.slice(0, slash) : primary).trim();
  const klass = slash >= 0 ? primary.slice(slash + 1).trim() : "";
  const tags = klass ? [klass] : undefined;
  if (!head) return { tags, ignoredSecond: ignoredSecond || undefined };
  return { categoryHint: head, tags, ignoredSecond: ignoredSecond || undefined };
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === "--" || cleaned === "+" || cleaned === "+-")
    return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

function hasFields(rec: Rec): boolean {
  return Boolean(
    rec.date ||
      rec.dateRaw ||
      rec.amountT !== null ||
      rec.amountU !== null ||
      rec.payee ||
      rec.memo ||
      rec.check ||
      rec.category ||
      rec.split,
  );
}

function isOpeningBalance(payee: string): boolean {
  return payee.trim().toLowerCase() === "opening balance";
}

function contractRow(row: ImportRow): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(row.postedOn) && Number.isInteger(row.amountCents);
}

/**
 * Full QIF parse, including file-level errors, per-row flags, and the
 * Opening Balance account-name hint. `parse` keeps only contract-valid rows.
 */
export function parseQifFile(text: string, options?: StatementParseOptions): QifParseResult {
  const today = todayIso(options);
  const held: { rec: Rec; include: boolean }[] = [];
  let include = true;
  let rec = emptyRec(1);
  let lineNo = 0;
  let readingAccount = false;
  let accountBlockName = "";
  const skippedTypes: string[] = [];
  const flush = () => {
    if (hasFields(rec)) held.push({ rec, include });
    rec = emptyRec(lineNo + 1);
  };

  for (const line of linesOf(text)) {
    lineNo += 1;
    if (!line.trim()) continue;
    const header = bangHeader(line);
    if (header) {
      flush();
      if (header.name === "type") {
        readingAccount = false;
        include = SUPPORTED.has(typeName(header.value));
        const rawType = header.value.trim();
        if (!include && rawType && !skippedTypes.includes(rawType)) skippedTypes.push(rawType);
      } else if (header.name === "account") {
        include = false;
        readingAccount = true;
      } else if (header.name === "option") {
        include = false;
        readingAccount = false;
      }
      continue;
    }
    if (line.startsWith("^")) {
      flush();
      continue;
    }
    if (!rec.startLine) rec.startLine = lineNo;
    const code = line[0] ?? "";
    const value = line.slice(1).trim();
    if (readingAccount && (code === "N" || code === "n") && value && !accountBlockName) {
      accountBlockName = value;
    }
    if (code === "D") {
      rec.dateRaw = value;
      rec.dateLine = lineNo;
      rec.date = readDate(value);
    } else if (code === "T") rec.amountT = value;
    else if (code === "U") rec.amountU = value;
    else if (code === "P") rec.payee = value;
    else if (code === "M") rec.memo = value;
    else if (code === "N") rec.check = value;
    else if (code === "L") rec.category = value;
    else if (code === "S" || code === "E" || code === "$") {
      rec.split = true;
      rec.splitLines += 1;
      if (code === "S" && value) rec.splitNames.push(value);
    }
  }
  flush();

  const dated = held
    .filter((item) => item.include && item.rec.date)
    .map((item) => ({ date: item.rec.date!, line: item.rec.dateLine || item.rec.startLine }));
  const fileHasApostrophe = dated.some((item) => item.date.apostrophe);
  const ordered = dated.flatMap((item) => {
    const year = expandYear(item.date.yearText, item.date.apostrophe, today, fileHasApostrophe);
    return year == null ? [] : [{ ...item, year }];
  });
  const detected = fileOrder(ordered);
  const order = options?.dateOrder ?? detected.order;
  if (!options?.dateOrder && detected.order === "conflict" && detected.lines) {
    const [first, second] = detected.lines;
    return {
      rows: [],
      errors: [
        {
          code: "conflicting-date-order",
          message: `This QIF file mixes day-first and month-first dates (e.g. line ${first} and line ${second}). Export it again with one date format.`,
          lines: detected.lines,
        },
      ],
      warnings: [],
    };
  }

  const rows: ImportRow[] = [];
  let accountHint: string | undefined;
  let skippedOpening = false;

  for (const item of held) {
    if (!item.include) continue;
    const category = item.rec.category ? readCategory(item.rec.category) : {};
    if (isOpeningBalance(item.rec.payee)) {
      skippedOpening = true;
      if (category.transferAccount) accountHint = category.transferAccount;
      continue;
    }

    const warnings: string[] = [];
    let postedOn = "";
    if (!item.rec.dateRaw) {
      warnings.push("invalid date");
    } else if (!item.rec.date) {
      warnings.push("invalid date");
    } else if (item.rec.date.yearText.length === 3) {
      warnings.push("3-digit year");
    } else {
      const year = expandYear(item.rec.date.yearText, item.rec.date.apostrophe, today, fileHasApostrophe);
      if (year == null) warnings.push("invalid date");
      else {
        const month = order === "dmy" ? item.rec.date.b : item.rec.date.a;
        const day = order === "dmy" ? item.rec.date.a : item.rec.date.b;
        const iso = toIso(year, month, day);
        if (!iso) warnings.push("invalid date");
        else {
          postedOn = iso;
          if (postedOn > plusOneYear(today)) warnings.push("date is more than a year ahead");
        }
      }
    }

    const amountRaw = item.rec.amountT ?? item.rec.amountU;
    let amountCents = 0;
    if (amountRaw == null || amountRaw.trim() === "") warnings.push("missing amount");
    else {
      const parsed = parseAmount(amountRaw);
      if (parsed == null) {
        warnings.push(amountRaw.trim() === "--" ? "invalid amount" : "missing amount");
      } else amountCents = parsed;
    }

    if (item.rec.split) {
      const count = item.rec.splitLines;
      const names = item.rec.splitNames.length ? `: ${item.rec.splitNames.join(", ")}` : "";
      warnings.push(`split detail not imported (${count} ${count === 1 ? "line" : "lines"}${names})`);
    }
    if (category.ignoredSecond) warnings.push("second category ignored");

    const row: ImportRow = {
      postedOn,
      amountCents,
      merchant: item.rec.payee || "Imported",
      memo: item.rec.memo,
      externalSource: "",
      externalId: "",
    };
    if (item.rec.check) row.checkNumber = item.rec.check;
    if (warnings.length) row.warnings = warnings;
    if (category.tags?.length) row.tags = category.tags;
    if (category.transferAccount) row.transferAccount = category.transferAccount;
    else if (category.categoryHint) row.categoryHint = category.categoryHint;
    rows.push(row);
  }

  if (!accountHint && accountBlockName) accountHint = accountBlockName;
  const warnings: string[] = [];
  for (const type of skippedTypes) warnings.push(`skipped !Type:${type}`);
  if (skippedOpening) warnings.push("Opening Balance skipped");
  const result: QifParseResult = { rows, errors: [], warnings };
  if (accountHint) result.accountHint = accountHint;
  return result;
}

/** Contract-valid QIF rows. Flagged rows stay on `parseQifFile`. */
export function parseQifStatement(text: string, options?: StatementParseOptions): ImportRow[] {
  return parseQifFile(text, options).rows.filter(contractRow);
}

/** QIF has no bank id, so externalSource stays empty. `.qif` is the only suffix. */
export const qifStatementParser: StatementParser = {
  id: "qif",
  externalSource: "",
  extensions: [".qif"],
  label: "QIF",
  detect(text) {
    let src = text;
    if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
    const head = src.trimStart().slice(0, 64).toLowerCase();
    return head.startsWith("!type:") || head.startsWith("!account") || head.startsWith("!option");
  },
  parse(text, options) {
    return parseQifStatement(text, options);
  },
  parseFile(text, options) {
    const parsed = parseQifFile(text, options);
    return {
      rows: parsed.rows,
      errors: parsed.errors,
      warnings: parsed.warnings,
      accountHint: parsed.accountHint,
    };
  },
};
