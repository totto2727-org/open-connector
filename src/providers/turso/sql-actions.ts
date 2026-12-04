import type { ActionDefinition } from "../../core/types.ts";

import { s } from "../../core/json-schema.ts";
import { defineProviderAction } from "../../core/provider-definition.ts";

const integer = s.object("An exact signed 64-bit SQLite integer.", {
  type: s.literal("integer"),
  value: s.string({ description: "The integer as a decimal string." }),
});
const blob = s.object("A SQLite blob.", {
  type: s.literal("blob"),
  base64: s.string({ description: "The bytes encoded as base64." }),
});
const float = s.object("A SQLite floating-point value.", { type: s.literal("float"), value: s.number() });
const argument = s.nullable(s.union([s.string(), s.number(), integer, float, blob]));
const cell = s.union([
  s.object("A SQLite NULL value.", { type: s.literal("null") }),
  integer,
  blob,
  s.object("A SQLite text value.", { type: s.literal("text"), value: s.string() }),
  float,
]);

const sqlResult = s.actionOutput(
  {
    columns: s.array("Column names in result order, including duplicates.", s.nullable(s.string())),
    rows: s.array("Result rows in column order.", s.array("Values in one row.", cell)),
    affectedRowCount: s.integer({ minimum: 0, description: "The affected row count returned by Turso." }),
    lastInsertRowId: s.nullableString("The last inserted row ID reported by Turso, as an exact decimal string."),
  },
  "The statement result returned by the configured Turso database.",
);
const table = s.string({ description: "The table name in the configured database." });
const filter = s.object("Match rows by one column value, including NULL.", {
  column: s.string({ description: "The column to match." }),
  value: argument,
});
const values = s.withExamples({ ...s.record("Values keyed by column name.", argument), minProperties: 1 }, [
  { name: "example" },
]);
export const sqliteColumnTypes: ReadonlyMap<string, string> = new Map([
  ["INTEGER", "INTEGER"],
  ["REAL", "REAL"],
  ["TEXT", "TEXT"],
  ["BLOB", "BLOB"],
  ["NUMERIC", "NUMERIC"],
]);
const column = s.object("A SQLite column definition.", {
  name: s.string({ description: "The column name." }),
  type: s.withEnum(s.string(), [...sqliteColumnTypes.keys()]),
});
const service = "turso";

export const tursoSqlActions: ActionDefinition[] = [
  defineProviderAction(service, {
    name: "execute_sql",
    operationType: "destructive",
    description:
      "Execute one SQLite statement against the database selected by the Turso database connection. The database token controls which statements are permitted.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        sql: s.string({ description: "One SQLite statement. Use placeholders for values passed in args." }),
        args: s.union(
          [
            s.array("Values in positional placeholder order.", argument),
            s.record("Values keyed by placeholder name without the :, @, or $ prefix.", argument),
          ],
          {
            description:
              "Bound SQL parameters. Use an integer object for integers outside the JavaScript safe integer range.",
          },
        ),
      },
      ["sql"],
      "A SQL statement and its positional or named parameters.",
    ),
    outputSchema: sqlResult,
  }),
  defineProviderAction(service, {
    name: "read_database",
    operationType: "read",
    description: "Read rows from a table with an optional column match and row limit.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        table,
        where: filter,
        limit: s.integer({ default: 100, description: "Maximum rows to return." }),
      },
      ["table"],
    ),
    outputSchema: sqlResult,
  }),
  defineProviderAction(service, {
    name: "write_database",
    operationType: "write",
    description: "Insert a row or update rows matching a column value. Values are bound as SQL parameters.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        table,
        change: s.oneOf([
          s.object("Insert a row.", { operation: s.literal("insert"), values }),
          s.object("Update matching rows.", { operation: s.literal("update"), values, where: filter }),
        ]),
      },
      ["table", "change"],
    ),
    outputSchema: sqlResult,
  }),
  defineProviderAction(service, {
    name: "delete_from_database",
    operationType: "destructive",
    description: "Delete rows matching a specified column value. The database token must authorize deletion.",
    requiredScopes: [],
    inputSchema: s.actionInput({ table, where: filter }, ["table", "where"]),
    outputSchema: sqlResult,
  }),
  defineProviderAction(service, {
    name: "evolve_schema",
    operationType: "destructive",
    description: "Create or drop a table, or add a column, using structured SQLite schema operations.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        table,
        change: s.oneOf([
          s.object("Create a table.", {
            operation: s.literal("create_table"),
            columns: s.array(column, { minItems: 1 }),
          }),
          s.object("Add a column.", { operation: s.literal("add_column"), column }),
          s.object("Drop a table.", { operation: s.literal("drop_table") }),
        ]),
      },
      ["table", "change"],
    ),
    outputSchema: sqlResult,
  }),
];
