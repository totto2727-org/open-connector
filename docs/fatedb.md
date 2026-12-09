# FateDB

The `fatedb` provider gives Open Connector authenticated HTTP access to a Cloudflare Access-protected FateDB instance.
It is proxy-only and has no provider-specific actions.

## Configure a connection

In the connection form, enter the Cloudflare Access service token **CF-Access-Client-Secret** and **CF-Access-Client-Id**.
Optionally set **FateDB Instance URL**; when omitted, it defaults to `https://fatedb.totto2727.dev`.
A trailing `/api` or `/` is optional.
The provider validates the service token with `GET /api/instance` and stores the normalized instance URL.

To configure a connection through the runtime API, send the service token secret, client ID, and optional instance URL together:

```bash
curl -sS -X POST "$OPENCONNECTOR_URL/v1/connections/fatedb/connect/api-key" \
  -H "authorization: Bearer $OPENCONNECTOR_ADMIN_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"apiKey":"<cf-access-client-secret>","extra":{"clientId":"<cf-access-client-id>","baseUrl":"https://fatedb.totto2727.dev"}}'
```

The Open Connector administrator token manages the connection.
The saved Cloudflare Access service token authorizes requests and is injected as `CF-Access-Client-Id` and `CF-Access-Client-Secret`.
Caller-supplied `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers cannot replace the saved service token.
Use HTTPS for public instances to protect the service token in transit.
URLs with embedded credentials, query parameters, or fragments are rejected.

Public instances work by default.
Private-network instances require a self-hosted runtime with `OOMOL_CONNECT_ALLOW_PRIVATE_NETWORK` enabled.
Loopback, reserved, link-local, and cloud-metadata targets remain blocked.
Cloudflare Workers cannot route to private-network addresses.
Redirects are not followed, including Cloudflare Access login redirects.

## Call the API

Give the runtime token an `allowedProxies` grant for `fatedb`.
If `allowedConnections` is nonempty, include the saved connection ID.
Select the saved connection with `x-oo-connector-app-id: <connection-id>` for raw runtime HTTP requests.
For `oo`, run `oo connector apps fatedb --json` to find its connection name and pass `--connection-name`.

```bash
oo connector proxy fatedb --connection-name '<connection-name>' --endpoint /api/graphs --method GET --json
```

Query a graph with Datalog through `/api/graphs/:id/query`:

```bash
oo connector proxy fatedb \
  --connection-name '<connection-name>' \
  --endpoint /api/graphs/default/query \
  --method POST \
  --body '{"query":"schema:type(E, T)"}' \
  --json
```

Call FateDB's `/mcp` JSON-RPC endpoint through the proxy:

```bash
oo connector proxy fatedb \
  --connection-name '<connection-name>' \
  --endpoint /mcp \
  --method POST \
  --body '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' \
  --json
```

The provider supports `/api` and its descendants, plus the exact `/mcp` endpoint.
Browser console HTML and static assets under `/` and `/assets` are not exposed.
Proxy responses use the normal runtime envelope and the shared 20 MiB response limit.
The buffered native route is also available at `/v1/passthrough/fatedb/api/...` and `/v1/passthrough/fatedb/mcp` for compatible HTTP clients.
It is not a streaming or binary transport.

The Cloudflare Access Service Auth (`non_identity`) policy on `fatedb.totto2727.dev` and FateDB's configured console grants remain authoritative.
Rotate or revoke the service token in `totto2727-org/infra` (Cloudflare Zero Trust Access), not through this provider.

## Sources

- [FateDB instance repository](https://github.com/totto2727-org/fatedb)
- [Cloudflare Access service tokens](https://developers.cloudflare.com/cloudflare-one/identity/service-tokens/)
