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

## Token-authenticated alternatives to hosted MCP

Turso documents OAuth 2.1 with PKCE for `https://mcp.turso.ai/mcp`. Its
protected-resource metadata identifies the OAuth authorization server and bearer
transport. The published integration does not establish support for a preissued
Platform API token or a database token at the hosted MCP URL. A bearer
header alone does not establish which credentials a service accepts. The hosted
provider uses OAuth. [Hosted integration](https://docs.turso.tech/integrations/mcp),
[protected-resource metadata](https://mcp.turso.ai/.well-known/oauth-protected-resource/mcp)

For preissued credentials, configure the existing **Turso** provider with a
Platform API token for control-plane operations and **Turso SQL** with a database
token for query execution. Turso defines independent permissions for those two
credentials. The table shows the existing action or the Platform API request
available through the existing `POST /v1/proxy/turso` route, subject to the
runtime's proxy and connection grants and Turso's token scope.
[Platform API token scopes](https://docs.turso.tech/api-reference/authentication),
[OpenConnector proxy](runtime-api.md#public-runtime-endpoints)

In the paths below, `{org}` is the organization slug and `{orgId}` is its UUID.
Use the UUID for v3 recovery endpoints. Proxy availability does not provide a
dedicated OpenConnector action grant for each endpoint. Use a least-privilege
Platform token when granting proxy access.

| Hosted tool                        | Existing token-authenticated path and differences                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_databases`                   | `turso.list_databases`. Use the Platform proxy's `group` query parameter for explicit group filtering. [List databases](https://docs.turso.tech/api-reference/databases/list)                                                                                                                                                                                                                                                    |
| `get_database`                     | `turso.get_database` for metadata. Use `GET /v1/organizations/{org}/databases/{db}/configuration` through the proxy for configuration fields separately. [Retrieve configuration](https://docs.turso.tech/api-reference/databases/configuration)                                                                                                                                                                                 |
| `create_database`                  | `turso.create_database` for basic creation. Engine selection is absent from the action. Turso's official CLI sends `use_tursodb` in the create request, which the existing Platform proxy can forward. [Create API](https://docs.turso.tech/api-reference/databases/create), [Turso CLI implementation](https://github.com/tursodatabase/turso-cli/blob/main/internal/turso/databases.go)                                        |
| `delete_database`                  | `turso.delete_database` for a database or branch. Turso enforces `db:delete` and deletion protection. [Delete API](https://docs.turso.tech/api-reference/databases/delete)                                                                                                                                                                                                                                                       |
| `create_branch`                    | Through the Platform proxy, `POST /v1/organizations/{org}/databases` with `name`, `group`, and `seed: { "type": "database", "name": "<source>" }`. Add `seed.timestamp` for point-in-time branching. [Branching](https://docs.turso.tech/features/branching), [PITR](https://docs.turso.tech/features/point-in-time-recovery)                                                                                                    |
| `list_branches`                    | Look up the source database ID, then use `GET /v1/organizations/{org}/databases` with the `parent` query set to that ID through the proxy. [List databases](https://docs.turso.tech/api-reference/databases/list)                                                                                                                                                                                                                |
| `set_database_config`              | `PATCH /v1/organizations/{org}/databases/{db}/configuration` through the proxy with `db:configure`. [Update configuration](https://docs.turso.tech/api-reference/databases/update-configuration)                                                                                                                                                                                                                                 |
| `database_analytics`               | Partial coverage. The proxy can call `GET /v1/organizations/{org}/databases/{db}/stats` for top queries and row counts, or `/usage` for aggregate activity in a time window. The documented APIs do not establish the hosted tool's frequency and latency rankings over a caller-selected window. [Stats](https://docs.turso.tech/api-reference/databases/stats), [Usage](https://docs.turso.tech/api-reference/databases/usage) |
| `read_database`                    | `turso_sql.execute_sql` on a connection using a read-only token or an applicable `data_read` grant.                                                                                                                                                                                                                                                                                                                              |
| `write_database`                   | `turso_sql.execute_sql` with a database token granting the applicable `data_add` and `data_update` permissions. Turso documents replacement statements under `data_add`, so this DB-token policy is not an exact INSERT/UPDATE tool contract.                                                                                                                                                                                    |
| `delete_from_database`             | `turso_sql.execute_sql` with the relevant `data_delete` permission.                                                                                                                                                                                                                                                                                                                                                              |
| `evolve_schema`                    | `turso_sql.execute_sql` with the appropriate `schema_add`, `schema_update`, or `schema_delete` permission. `DROP TABLE` also requires `data_delete`.                                                                                                                                                                                                                                                                             |
| `list_deleted_databases`           | `GET /v3/organizations/{orgId}/databases?deleted=true` through the proxy. [List deleted databases](https://docs.turso.tech/api-reference/databases/list-deleted)                                                                                                                                                                                                                                                                 |
| `restore_database`                 | `POST /v3/organizations/{orgId}/databases/{dbId}/restore` through the proxy. Paid plan, admin or owner, and enabled recovery required. [Restore database](https://docs.turso.tech/api-reference/databases/restore)                                                                                                                                                                                                               |
| `list_deleted_groups`              | `GET /v3/organizations/{orgId}/deleted-groups` through the proxy. This requires an organization-level token. [List deleted groups](https://docs.turso.tech/api-reference/groups/list-deleted)                                                                                                                                                                                                                                    |
| `restore_group`                    | `POST /v3/organizations/{orgId}/groups/{groupId}/restore` through the proxy. Paid plan, admin or owner, and enabled recovery required. Use an eligible organization token. [Restore group](https://docs.turso.tech/api-reference/groups/restore)                                                                                                                                                                                 |
| `set_organization_restore_enabled` | `PATCH /v1/organizations/{org}` with `restore_enabled` through the proxy. Changing organization settings requires an admin or owner and an organization-level token without an explicit scope list. [Update organization](https://docs.turso.tech/api-reference/organizations/update), [Platform API token scopes](https://docs.turso.tech/api-reference/authentication#organization-scoped-tokens-with-scopes)                  |

The four SQL alternatives share one OpenConnector action ID. Use separate
database connections and connection grants with narrower database tokens when
separate permissions are required. The database enforces those permissions.
This provides neither the hosted MCP's separate SQL action IDs nor identical SQL
acceptance rules. [Database token permissions](https://docs.turso.tech/sdk/authorization/fine-grained-permissions)
