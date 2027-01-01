/**
 * MCP tool list returned by `tools/list` (and `initialize`).
 *
 * `inputSchema` describes the arguments each tool accepts (HJ-033 / HJ-036).
 * `list_transactions` and `list_jars` publish the HJ-048 paging and filter
 * fields from `transactionQueryWireSchema`. `tools/call` forwards only the
 * keys declared on that schema.
 */

import { transactionQueryWireSchema } from "./txn-query.ts";

export type McpTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

const DRAFT = "https://json-schema.org/draft/2020-12/schema";

function objectSchema(
  description: string,
  properties: Record<string, unknown>,
): Record<string, unknown> {
  return {
    $schema: DRAFT,
    type: "object",
    additionalProperties: false,
    description,
    properties,
  };
}

const noArgs = objectSchema("This tool takes no arguments.", {});

const txnQueryProperties = { ...transactionQueryWireSchema.properties };

export const WRITE_TOOLS = new Set(["add_transaction"]);

export function toolsForScope(scope: "read" | "write"): McpTool[] {
  return scope === "write" ? TOOLS : TOOLS.filter((tool) => !WRITE_TOOLS.has(tool.name));
}

export function declaredArgumentKeys(schema: Record<string, unknown>): string[] {
  const properties = schema.properties;
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return [];
  return Object.keys(properties as Record<string, unknown>);
}

/** Keep only keys declared on the tool `inputSchema`. Undeclared keys are dropped. */
export function pickDeclaredArguments(
  schema: Record<string, unknown>,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  if (!args || typeof args !== "object" || Array.isArray(args)) return picked;
  for (const key of declaredArgumentKeys(schema)) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) continue;
    const value = args[key];
    if (value === undefined) continue;
    picked[key] = value;
  }
  return picked;
}

/**
 * Turn declared MCP arguments into HTTP query params.
 * Repeatable `tag` accepts a string or an array of strings.
 */
export function declaredQueryFromArgs(
  schema: Record<string, unknown>,
  args: Record<string, unknown>,
): URLSearchParams {
  const query = new URLSearchParams();
  const picked = pickDeclaredArguments(schema, args);
  for (const [key, value] of Object.entries(picked)) {
    if (value == null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item == null) continue;
        query.append(key, String(item));
      }
      continue;
    }
    const text = String(value);
    if (!text) continue;
    query.set(key, text);
  }
  return query;
}

export const TOOLS: McpTool[] = [
  {
    name: "spending_summary",
    description: "This month's spending by category and net worth.",
    inputSchema: noArgs,
  },
  { name: "list_accounts", description: "Balances for every account.", inputSchema: noArgs },
  {
    name: "list_transactions",
    description:
      "Transactions, newest first. Optional from, to, limit, cursor, accountId, categoryId, personId, tag, and source. The response includes nextCursor.",
    inputSchema: objectSchema(
      "A page of transactions. Repeat tag to require every listed tag.",
      txnQueryProperties,
    ),
  },
  {
    name: "upcoming_bills",
    description: "Bills, subscriptions, and expected income.",
    inputSchema: noArgs,
  },
  { name: "net_worth", description: "Assets, debts, and net worth.", inputSchema: noArgs },
  {
    name: "portfolio",
    description: "Lots, typed prices, Dietz and IRR, and dividend flows. Not a live quote.",
    inputSchema: noArgs,
  },
  { name: "list_goals", description: "Savings goals and progress.", inputSchema: noArgs },
  {
    name: "list_alerts",
    description: "Open watchlist and bill alerts, each with a path inside HoneyJar.",
    inputSchema: noArgs,
  },
  { name: "list_people", description: "People on the household.", inputSchema: noArgs },
  {
    name: "list_documents",
    description: "Document names. Bodies are not included.",
    inputSchema: noArgs,
  },
  { name: "list_utilities", description: "Meters, columns, and readings.", inputSchema: noArgs },
  {
    name: "list_jars",
    description:
      "Personal, business, and property jars. Pass id for one jar's transactions, with optional from, to, limit, cursor, accountId, categoryId, personId, tag, and source. The jar page includes nextCursor.",
    inputSchema: objectSchema("One jar, or every jar when id is omitted.", {
      id: {
        type: "string",
        description: "Jar id. Omit it to list jars without their transactions.",
      },
      ...txnQueryProperties,
    }),
  },
  {
    name: "add_transaction",
    description:
      "Add one transaction and move that account balance. amountCents is integer cents, negative for money out. A read-only key cannot call this. Bank ids (externalSource, externalId) are read-only and cannot be set here.",
    inputSchema: {
      $schema: DRAFT,
      type: "object",
      additionalProperties: false,
      description: "The transaction to add.",
      required: ["accountId", "merchant", "amountCents"],
      properties: {
        accountId: { type: "string", description: "Account id from list_accounts." },
        merchant: { type: "string", description: "Who was paid or who paid you." },
        amountCents: { type: "integer", description: "Integer cents. Negative is money out." },
        postedOn: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
        memo: { type: "string" },
        categoryId: { type: "string" },
        personId: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
    },
  },
];
