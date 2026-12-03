# Turso connections and SQL

The **Turso** provider supports two credential types. Keep the existing
**Platform API Token** connection for administrative actions and the Platform
proxy. Create a separate, named **Custom Credential** connection for each
database and permission set. Enter the hostname shown by
`turso db show <database> --http-url` without the scheme or path, and a
database token created with `turso db tokens create <database>`.

Select the database connection by alias when calling SQL actions. Keep the
existing default connection for Platform clients that omit the alias.
OpenConnector resolves the selected connection and checks the caller's
connection and action grants. SQL actions require a database credential, and
administrative actions and the proxy require a Platform API credential. The
stored database token is sent to the configured Turso Cloud hostname's SQL
pipeline.

Send the following JSON to `POST /v1/actions/turso.execute_sql` with your
OpenConnector runtime token.

```json
{
  "connectionName": "reporting",
  "input": {
    "sql": "SELECT id, name FROM customers WHERE status = :status",
    "args": { "status": "active" }
  }
}
```

Use an array for positional parameters such as `?`, or an object for named
parameters. Omit the parameter prefix from object keys. For exact 64-bit
integers outside JavaScript's safe integer range, use
`{"type":"integer","value":"9007199254740993"}`. For bytes, use
`{"type":"blob","base64":"..."}`.

The action executes one statement per call. The result includes ordered
`columns` and `rows` with typed SQLite values, `affectedRowCount`, and
`lastInsertRowId` as a decimal string or null. Grant `turso.execute_sql` only
where the caller should be able to run arbitrary statements within the database
token's permissions. [Turso SQL over HTTP](https://docs.turso.tech/sdk/http/reference)

## Individually grantable SQL operations

| Action                       | Input                                                                                             | Database permission                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `turso.read_database`        | `table`, optional `where: { column, value }` and `limit`                                          | Read-only token or `data_read` on the relevant tables                 |
| `turso.write_database`       | `table` and `change: { operation: "insert", values }` or `{ operation: "update", values, where }` | `data_add` or `data_update`                                           |
| `turso.delete_from_database` | `table` and `where: { column, value }`                                                            | `data_delete`                                                         |
| `turso.evolve_schema`        | `table` and `change`: `create_table` with `columns`, `add_column` with `column`, or `drop_table`  | The applicable schema permission, plus `data_delete` for `DROP TABLE` |

These actions use fixed statement shapes, quote identifiers, and bind data
values. Turso enforces table and operation permissions, including permissions
needed for database-side effects. Use least-privilege tokens and separate
connection grants for callers with different permissions. The structured read
supports a single-table scan and optional equality filter. The write and delete
actions support one equality predicate for targeting rows. The schema action
supports table creation, column addition, and table deletion. For joins, complex
predicates, indexes, or other unrestricted SQL syntax, use the generic action
with an appropriate database token and action grant.
[Turso database token permissions](https://docs.turso.tech/sdk/authorization/fine-grained-permissions)

## Mapping hosted Turso operations to direct APIs

These actions use the Turso Platform or SQL HTTP APIs. The hosted MCP catalog is
a reference for the operation names. Existing organization, group, location,
and database action IDs retain their Platform connection behavior. The Platform
proxy has its own grant. To restrict callers to selected actions, leave the
proxy grant off and grant only their required actions and connection IDs.
[Turso hosted MCP guide](https://docs.turso.tech/integrations/mcp),
[Turso recovery guide](https://docs.turso.tech/features/recover-deleted-databases)

| Hosted operation                   | OpenConnector action and direct API behavior                                                                                                                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_databases`                   | `turso.list_databases` with optional `group` filter.                                                                                                                                                                    |
| `get_database`                     | `turso.get_database` returns Platform metadata. Use `turso.get_database_config` for configuration fields.                                                                                                               |
| `create_database`                  | `turso.create_database` with optional `useTursoDb` engine selection.                                                                                                                                                    |
| `delete_database`                  | `turso.delete_database` deletes a database or branch, subject to Turso deletion protection.                                                                                                                             |
| `create_branch`                    | `turso.create_branch` creates a database from `source`, optionally at the given `timestamp`.                                                                                                                            |
| `list_branches`                    | `turso.list_branches` filters by the parent database UUID from `get_database` at `database.raw.DbId`.                                                                                                                   |
| `set_database_config`              | `turso.set_database_config` patches selected protection, size, read/write, or network settings.                                                                                                                         |
| `database_analytics`               | `turso.database_analytics` returns the Platform stats endpoint's top queries and row counts. The documented endpoint does not support a caller-selected time range or the hosted tool's frequency and latency rankings. |
| `read_database`                    | `turso.read_database` supports a structured table read. `turso.execute_sql` with a read-only token supports arbitrary read queries.                                                                                     |
| `write_database`                   | `turso.write_database` supports structured insert and update.                                                                                                                                                           |
| `delete_from_database`             | `turso.delete_from_database` supports a structured, filtered delete.                                                                                                                                                    |
| `evolve_schema`                    | `turso.evolve_schema` supports the structured schema changes listed above.                                                                                                                                              |
| `list_deleted_databases`           | `turso.list_deleted_databases` lists recoverable databases with an optional page cursor and name filter.                                                                                                                |
| `restore_database`                 | `turso.restore_database` restores by UUID, with an optional new name.                                                                                                                                                   |
| `list_deleted_groups`              | `turso.list_deleted_groups` lists recoverable groups with an optional page cursor.                                                                                                                                      |
| `restore_group`                    | `turso.restore_group` restores the group and eligible databases, and returns per-database failures.                                                                                                                     |
| `set_organization_restore_enabled` | `turso.set_organization_restore_enabled` enables or disables recovery at the organization level.                                                                                                                        |

Administrative permissions are enforced by Turso. The v3 recovery actions use
the organization UUID from `get_organization` at `organization.raw.id`.
Recovery depends on the Turso plan and organization settings. Group recovery
uses an eligible organization-level token. Changing organization settings
requires an admin or owner and an organization-scoped token without an explicit
scope list. [Platform API token scopes](https://docs.turso.tech/api-reference/authentication),
[Database stats](https://docs.turso.tech/api-reference/databases/stats)
