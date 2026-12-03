import type { ActionDefinition } from "../../core/types.ts";

import { s } from "../../core/json-schema.ts";
import { defineProviderAction } from "../../core/provider-definition.ts";

const integer = s.object("An exact signed 64-bit SQLite integer.", {
  type: s.literal("integer"),
  value: s.string({ pattern: "^-?[0-9]+$", description: "The integer as a decimal string." }),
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

export const tursoSqlActions: ActionDefinition[] = [
  defineProviderAction("turso_sql", {
    name: "execute_sql",
    operationType: "destructive",
    description:
      "Execute one SQLite statement against the database selected by the Turso SQL connection. The database token controls which statements are permitted.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        sql: s.nonEmptyString("One SQLite statement. Use placeholders for values passed in args."),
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
    outputSchema: s.actionOutput(
      {
        columns: s.array("Column names in result order, including duplicates.", s.nullable(s.string())),
        rows: s.array("Result rows in column order.", s.array("Values in one row.", cell)),
        affectedRowCount: s.integer({ minimum: 0, description: "The affected row count returned by Turso." }),
        lastInsertRowId: s.nullableString("The last inserted row ID reported by Turso, as an exact decimal string."),
      },
      "The statement result returned by the configured Turso database.",
    ),
  }),
];
