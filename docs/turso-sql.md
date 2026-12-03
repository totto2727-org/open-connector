# Turso SQL

Create a **Turso SQL** connection in OpenConnector for each database you want to use.
Enter the hostname from `turso db show <database> --http-url` without the scheme or
path, and a database-scoped token minted with `turso db tokens create <database>`.
Use a read-only database token for a connection intended for reads. The server
stores the token with the connection and sends it to that database over HTTPS.

Grant the runtime token access to `turso_sql.execute_sql` and the specific
connection IDs it should use. Select a connection by its alias when invoking the
action. For example, send the following JSON to
`POST /v1/actions/turso_sql.execute_sql` with your OpenConnector runtime token.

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
parameters. Omit the parameter prefix from object keys. For exact 64-bit integers
outside JavaScript's safe integer range, send
`{"type":"integer","value":"9007199254740993"}`. For binary data, send a
`{"type":"blob","base64":"..."}` object.

The response includes ordered `columns` and `rows` with typed SQLite values,
`affectedRowCount`, and `lastInsertRowId` as a decimal string or null. The
action executes one statement per call. The database token governs read and write
permissions, including statements that change or drop data.

Turso organization, group, and database management continue to use the **Turso**
provider and its Platform API token.

## Hosted Turso Cloud MCP

The **Turso Cloud MCP** provider exposes the documented hosted Turso tools as
individually grantable OpenConnector actions. Connect an OAuth client registered
for your OpenConnector callback URL. Choose the organization, optional group,
and permissions on Turso's consent screen.

Use `turso_mcp.list_tools` on the chosen connection to obtain the current
argument schema, then pass that tool's arguments as the action's `input`.
The hosted server supplies the schemas for the active grant and returns its
tool result under `data.result`. An action always invokes the upstream tool
associated with its action ID. Turso applies the consent grant and the chosen
tool's SQL constraints on the server.

| Hosted Turso tool                  | OpenConnector action                         | Operation   | Coverage                                                    |
| ---------------------------------- | -------------------------------------------- | ----------- | ----------------------------------------------------------- |
| `list_databases`                   | `turso_mcp.list_databases`                   | Read        | Databases visible to the organization or group grant.       |
| `get_database`                     | `turso_mcp.get_database`                     | Read        | Database metadata, engine, hostname and access settings.    |
| `create_database`                  | `turso_mcp.create_database`                  | Write       | Database creation and engine selection.                     |
| `delete_database`                  | `turso_mcp.delete_database`                  | Destructive | Delete a database or branch.                                |
| `create_branch`                    | `turso_mcp.create_branch`                    | Write       | Branch from the current database or a point-in-time backup. |
| `list_branches`                    | `turso_mcp.list_branches`                    | Read        | List a database's branches.                                 |
| `set_database_config`              | `turso_mcp.set_database_config`              | Write       | Deletion protection, size limit, IP and VPC allow rules.    |
| `database_analytics`               | `turso_mcp.database_analytics`               | Read        | Top queries by frequency or latency over a time window.     |
| `read_database`                    | `turso_mcp.read_database`                    | Read        | Turso-enforced read-only SQL.                               |
| `write_database`                   | `turso_mcp.write_database`                   | Write       | Turso's INSERT and UPDATE tool.                             |
| `delete_from_database`             | `turso_mcp.delete_from_database`             | Destructive | Delete rows through Turso's DELETE tool.                    |
| `evolve_schema`                    | `turso_mcp.evolve_schema`                    | Destructive | Schema changes, including DROP.                             |
| `list_deleted_databases`           | `turso_mcp.list_deleted_databases`           | Read        | Discover recoverable databases and their IDs.               |
| `restore_database`                 | `turso_mcp.restore_database`                 | Write       | Restore an eligible database by ID.                         |
| `list_deleted_groups`              | `turso_mcp.list_deleted_groups`              | Read        | Discover recoverable groups and their IDs.                  |
| `restore_group`                    | `turso_mcp.restore_group`                    | Write       | Restore an eligible group and its databases.                |
| `set_organization_restore_enabled` | `turso_mcp.set_organization_restore_enabled` | Write       | Set organization recovery policy with an eligible grant.    |

The inventory uses Turso's [hosted MCP guide](https://docs.turso.tech/integrations/mcp),
[official plugin tool list](https://github.com/tursodatabase/turso-mcp/blob/a5060cb8d9d2682eb67dd33f12f83f5f6249747c/codex/skills/turso/SKILL.md),
and [recovery documentation](https://docs.turso.tech/features/recover-deleted-databases).
The hosted `tools/list` endpoint requires OAuth. Tool availability and recovery
eligibility also depend on the Turso grant, plan, and organization settings.

Use the existing **Turso** Platform API provider for its separate organization,
location and group administration actions. Use **Turso SQL** for bound
parameters, exact SQLite values and affected-row counts on a configured database
connection. Grant the generic SQL action only when its database token provides
the intended access.
