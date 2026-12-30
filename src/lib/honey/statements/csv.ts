import { parseCsv } from "../calc.ts";
import type { StatementParser } from "./types.ts";

/**
 * Built-in catch-all. The registry always appends this adapter last.
 * `detect` accepts every file, so a format that declined still parses as CSV.
 * The object is frozen: callers cannot replace `detect` or turn CSV off.
 */
export const csvStatementParser: StatementParser = Object.freeze({
  id: "csv",
  externalSource: "",
  extensions: Object.freeze([".csv"]),
  label: "CSV",
  detect: () => true,
  parse(text: string) {
    return parseCsv(text);
  },
});
