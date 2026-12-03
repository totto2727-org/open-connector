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
