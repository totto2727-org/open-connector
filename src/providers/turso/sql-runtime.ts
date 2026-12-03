import type { ProviderActionHandlerSubset, ProviderRuntimeHandler } from "../provider-runtime.ts";

import { optionalNumber, optionalRawString, optionalRecord } from "../../core/cast.ts";
import { assertPublicHttpUrl } from "../../core/request.ts";
import {
  ProviderRequestError,
  providerInputError,
  providerResponseError,
  readProviderJsonBody,
  requiredInputString,
  requiredResponseRecord,
  runProviderRequest,
} from "../provider-runtime.ts";
import { sqliteColumnTypes } from "./sql-actions.ts";

export interface TursoSqlContext {
  url: URL;
  token: string;
  fetcher: typeof fetch;
  signal?: AbortSignal;
}

type SqlValue =
  | { type: "null" }
  | { type: "text" | "integer"; value: string }
  | { type: "float"; value: number }
  | { type: "blob"; base64: string };

interface SqlResult {
  columns: (string | null)[];
  rows: SqlValue[][];
  affectedRowCount: number;
  lastInsertRowId: string | null;
}

const decimalInteger = /^-?[0-9]+$/u;
const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}(?:==)?|[A-Za-z0-9+/]{3}=?)?$/u;

export function createTursoSqlContext(
  values: Record<string, string>,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): TursoSqlContext {
  const hostname = requiredInputString(values.hostname, "hostname");
  const destination = assertPublicHttpUrl(`https://${hostname}`, {
    fieldName: "hostname",
    createError: providerInputError,
  });
  // Keep the database credential within Turso's HTTPS origin. The shared fetcher screens resolved addresses.
  if (!destination.hostname.endsWith(".turso.io") || destination.username || destination.password || destination.port) {
    throw providerInputError(
      "hostname must target a Turso Cloud HTTPS endpoint without user information or a custom port",
    );
  }
  const token = requiredInputString(values.databaseToken, "databaseToken");
  return { url: new URL("/v2/pipeline", destination.origin), token, fetcher, signal };
}

export async function executeTursoSql(
  input: Record<string, unknown>,
  context: TursoSqlContext,
  phase: "execute" | "validate" = "execute",
): Promise<SqlResult> {
  const sql = requiredInputString(input.sql, "sql");
  const args = input.args;
  const namedArgs = optionalRecord(args);
  if (args !== undefined && !Array.isArray(args) && !namedArgs) {
    throw providerInputError("args must be an array of positional arguments or an object of named arguments");
  }
  const stmt = {
    sql,
    args: Array.isArray(args) ? args.map(encodeArgument) : undefined,
    named_args: namedArgs
      ? Object.entries(namedArgs).map(([name, value]) => ({ name, value: encodeArgument(value) }))
      : undefined,
    want_rows: true,
  };

  return runProviderRequest({ signal: context.signal, label: "Turso SQL" }, async (signal) => {
    const response = await context.fetcher(context.url, {
      method: "POST",
      headers: { authorization: `Bearer ${context.token}`, "content-type": "application/json" },
      body: JSON.stringify({ requests: [{ type: "execute", stmt }, { type: "close" }] }),
      redirect: "manual",
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      const status = response.status;
      if (status === 401 || status === 403) {
        throw new ProviderRequestError(phase === "validate" ? 400 : status, "Turso rejected the database credential");
      }
      throw new ProviderRequestError(status >= 400 ? status : 502, `Turso SQL request returned HTTP ${status}`);
    }
    const payload = await readProviderJsonBody(response, {
      emptyBody: null,
      invalidJsonMessage: "Turso SQL returned invalid JSON",
    });
    return decodeResult(payload, phase);
  });
}

export const tursoSqlHandlers: ProviderActionHandlerSubset<"turso", ProviderRuntimeHandler<TursoSqlContext>> = {
  execute_sql: executeTursoSql,
  read_database(input, context) {
    const table = databaseTable(input.table);
    const limit = optionalNumber(input.limit) ?? 100;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
      throw providerInputError("limit must be an integer between 1 and 1000");
    }
    if (input.where === undefined) {
      return executeTursoSql({ sql: `SELECT * FROM ${table} LIMIT ?`, args: [limit] }, context);
    }
    const match = sqlMatch(table, input.where);
    return executeTursoSql(
      { sql: `SELECT * FROM ${table} WHERE ${match.expression} LIMIT ?`, args: [match.value, limit] },
      context,
    );
  },
  write_database(input, context) {
    const table = databaseTable(input.table);
    const change = optionalRecord(input.change);
    const values = Object.entries(optionalRecord(change?.values) ?? {});
    if (values.length === 0) throw providerInputError("change.values must contain at least one column");
    const columns = values.map(([name]) => quoteIdentifier(name, "column name"));
    const args = values.map(([, value]) => value);
    switch (change?.operation) {
      case "insert": {
        const placeholders = columns.map(() => "?").join(", ");
        return executeTursoSql(
          { sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`, args },
          context,
        );
      }
      case "update": {
        const match = sqlMatch(table, change.where);
        const assignments = columns.map((column) => `${column} = ?`).join(", ");
        return executeTursoSql(
          { sql: `UPDATE ${table} SET ${assignments} WHERE ${match.expression}`, args: [...args, match.value] },
          context,
        );
      }
      default:
        throw providerInputError("change.operation must be insert or update");
    }
  },
  delete_from_database(input, context) {
    const table = databaseTable(input.table);
    const match = sqlMatch(table, input.where);
    return executeTursoSql({ sql: `DELETE FROM ${table} WHERE ${match.expression}`, args: [match.value] }, context);
  },
  evolve_schema(input, context) {
    const table = databaseTable(input.table);
    const change = optionalRecord(input.change);
    switch (change?.operation) {
      case "create_table": {
        if (!Array.isArray(change.columns) || change.columns.length === 0) {
          throw providerInputError("change.columns must contain at least one column definition");
        }
        const columns = change.columns.map(sqlColumnDefinition).join(", ");
        return executeTursoSql({ sql: `CREATE TABLE ${table} (${columns})` }, context);
      }
      case "add_column":
        return executeTursoSql(
          { sql: `ALTER TABLE ${table} ADD COLUMN ${sqlColumnDefinition(change.column)}` },
          context,
        );
      case "drop_table":
        return executeTursoSql({ sql: `DROP TABLE ${table}` }, context);
      default:
        throw providerInputError("change.operation must be create_table, add_column, or drop_table");
    }
  },
};

interface SqlMatch {
  expression: string;
  value: unknown;
}

function sqlMatch(table: string, raw: unknown): SqlMatch {
  const match = optionalRecord(raw);
  if (!match || match.value === undefined) throw providerInputError("where must contain a column and value");
  // Qualify the column so SQLite never falls back to a double-quoted string when the column is missing.
  return { expression: `${table}.${quoteIdentifier(match.column, "where.column")} IS ?`, value: match.value };
}

function sqlColumnDefinition(raw: unknown): string {
  const column = optionalRecord(raw);
  const type = requiredInputString(column?.type, "column.type");
  if (!sqliteColumnTypes.includes(type)) throw providerInputError("column.type is unsupported");
  return `${quoteIdentifier(column?.name, "column.name")} ${type}`;
}

function databaseTable(name: unknown): string {
  return `main.${quoteIdentifier(name, "table")}`;
}

function quoteIdentifier(raw: unknown, label: string): string {
  const name = optionalRawString(raw);
  if (!name || name.includes("\0")) throw providerInputError(`${label} must be a nonempty SQLite identifier`);
  return `"${name.replaceAll('"', '""')}"`;
}

function encodeArgument(value: unknown): SqlValue {
  if (value === null) return { type: "null" };
  const text = optionalRawString(value);
  if (text !== undefined) return { type: "text", value: text };
  const number = optionalNumber(value);
  if (number !== undefined && Number.isFinite(number)) {
    if (!Number.isInteger(number)) return { type: "float", value: number };
    if (Number.isSafeInteger(number)) return { type: "integer", value: String(number) };
    throw providerInputError("Pass unsafe integer arguments as typed integer or float objects");
  }
  const record = optionalRecord(value);
  if (record?.type === "integer") {
    const integer = optionalRawString(record.value);
    if (integer && integer.length <= 20 && decimalInteger.test(integer)) {
      const parsed = BigInt(integer);
      if (BigInt.asIntN(64, parsed) === parsed) return { type: "integer", value: parsed.toString() };
    }
  }
  if (record?.type === "float") {
    const float = optionalNumber(record.value);
    if (float !== undefined && Number.isFinite(float)) return { type: "float", value: float };
  }
  if (record?.type === "blob") {
    const encoded = optionalRawString(record.base64);
    if (encoded !== undefined && base64.test(encoded)) return { type: "blob", base64: encoded };
  }
  throw providerInputError("Each SQL argument must be null, text, a number, a signed 64-bit integer, or a base64 blob");
}

function decodeResult(payload: unknown, phase: "execute" | "validate"): SqlResult {
  const envelope = requiredResponseRecord(payload, "Turso SQL response");
  const execute = Array.isArray(envelope.results) ? optionalRecord(envelope.results[0]) : undefined;
  if (execute?.type === "error") {
    const code = optionalRawString(optionalRecord(execute.error)?.code);
    const suffix = code && /^[A-Z][A-Z0-9_]{0,63}$/u.test(code) ? ` (${code})` : "";
    const unauthorized = code === "AUTH_ERROR" || code === "SQLITE_AUTH" || code?.startsWith("SQLITE_READONLY");
    throw new ProviderRequestError(
      unauthorized && phase === "execute" ? 403 : 400,
      `Turso rejected the SQL statement${suffix}`,
    );
  }

  const response = optionalRecord(execute?.response);
  const result = optionalRecord(response?.result);
  const affectedRowCount = optionalNumber(result?.affected_row_count);
  const lastInsertRowId = result?.last_insert_rowid;
  if (
    execute?.type !== "ok" ||
    response?.type !== "execute" ||
    !Array.isArray(result?.cols) ||
    !Array.isArray(result.rows) ||
    affectedRowCount === undefined ||
    !Number.isSafeInteger(affectedRowCount) ||
    affectedRowCount < 0 ||
    (lastInsertRowId !== null && (typeof lastInsertRowId !== "string" || !decimalInteger.test(lastInsertRowId)))
  ) {
    throw providerResponseError("Turso SQL returned an invalid statement result");
  }
  const columns = result.cols.map((column: unknown) => {
    const rawName = optionalRecord(column)?.name;
    if (rawName === null) return null;
    const name = optionalRawString(rawName);
    if (name === undefined) throw providerResponseError("Turso SQL returned an invalid column name");
    return name;
  });
  const rows = result.rows.map((row: unknown) => {
    if (!Array.isArray(row) || row.length !== columns.length) {
      throw providerResponseError("Turso SQL returned an invalid row");
    }
    return row.map(decodeCell);
  });
  return { columns, rows, affectedRowCount, lastInsertRowId };
}

function decodeCell(raw: unknown): SqlValue {
  const cell = requiredResponseRecord(raw, "Turso SQL result value");
  const text = optionalRawString(cell.value);
  switch (cell.type) {
    case "null":
      return { type: "null" };
    case "text":
      if (text !== undefined) return { type: "text", value: text };
      break;
    case "integer":
      if (text !== undefined && decimalInteger.test(text)) return { type: "integer", value: text };
      break;
    case "float": {
      const value = optionalNumber(cell.value);
      if (value !== undefined && Number.isFinite(value)) return { type: "float", value };
      break;
    }
    case "blob": {
      const encoded = optionalRawString(cell.base64);
      if (encoded !== undefined) return { type: "blob", base64: encoded };
      break;
    }
  }
  throw providerResponseError("Turso SQL returned an invalid result value");
}
