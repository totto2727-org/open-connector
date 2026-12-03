import { optionalNumber, optionalRawString, optionalRecord } from "../../core/cast.ts";
import {
  ProviderRequestError,
  providerInputError,
  providerResponseError,
  readProviderJsonBody,
  requiredInputString,
  requiredResponseRecord,
  runProviderRequest,
} from "../provider-runtime.ts";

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
  const hostname = requiredInputString(values.hostname, "hostname").toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.turso\.io$/u.test(hostname)) {
    throw providerInputError("hostname must be a Turso Cloud database hostname ending in .turso.io");
  }

  const token = requiredInputString(values.databaseToken, "databaseToken");
  if (!/^[A-Za-z0-9._~-]+$/u.test(token)) {
    throw providerInputError("databaseToken contains invalid characters");
  }
  return { url: new URL(`https://${hostname}/v2/pipeline`), token, fetcher, signal };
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
