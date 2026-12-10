# Fork differences from upstream

This document records maintained differences between [totto2727-org/open-connector](https://github.com/totto2727-org/open-connector) and [oomol-lab/open-connector](https://github.com/oomol-lab/open-connector).
It includes changes committed locally before the organization fork was created, not only the Monid provider addition.
It is a fork-maintenance reference, not a work-progress log.

## Comparison baseline

The recorded upstream baseline is [`ac0cf61313f766ed8c660118a1d53137dd29ae8c`](https://github.com/oomol-lab/open-connector/commit/ac0cf61313f766ed8c660118a1d53137dd29ae8c).
The fork incorporates upstream provider, runtime, security, migration, and dependency updates through this revision while preserving the retained differences below.
The existing local history was first merged with upstream revision `0535653ace7338adb346ccf564458eb7a57bdefd` in [`88b8488b761727d2319bb460817694da97288da9`](https://github.com/totto2727-org/open-connector/commit/88b8488b761727d2319bb460817694da97288da9), then published to the fork's `main` branch.
The Monid, Projektor, and FateDB providers and the buffered native HTTP adapter are additional maintained fork features.

| Remote     | Repository                                            | Role                                                                       |
| ---------- | ----------------------------------------------------- | -------------------------------------------------------------------------- |
| `origin`   | `https://github.com/totto2727-org/open-connector.git` | Publish fork branches and target pull requests at this repository's `main` |
| `upstream` | `https://github.com/oomol-lab/open-connector.git`     | Fetch original history for comparison and synchronization                  |

No pull request to the original repository is required for these fork-local changes.
The virtual workspace maps this independent repository to `fork/app/open-connector/` and ignores its contents at the workspace root.

## Cloudflare MCP OAuth backport

The full upstream comparison baseline above is unchanged.
The fork separately backports the Worker handler and consent UI from [`85a09391bb691ede5a2e71acef7b1ba175440754`](https://github.com/oomol-lab/open-connector/commit/85a09391bb691ede5a2e71acef7b1ba175440754), including [Worker MCP OAuth (#757)](https://github.com/oomol-lab/open-connector/pull/757), [consent scopes (#762)](https://github.com/oomol-lab/open-connector/pull/762), and the Worker policy fix in [`a037cebc9`](https://github.com/oomol-lab/open-connector/commit/a037cebc9).
It uses the same locked `@cloudflare/workers-oauth-provider` version, `1.2.3`, without backporting the Node authorization server or its SQL migrations.
The fork gates OAuth by a dedicated API origin, verifies the Cloudflare Access assertion on the consent route instead of asking for an administrator password, and uses the verified Access subject as the OAuth grant owner.
Direct MCP authentication accepts individually issued D1 keys on both Worker hosts.
OAuth access and refresh use a dedicated, revocable D1 key for each MCP connection.
The existing Worker host uses direct bearer authentication for MCP.
The fork's tracked Wrangler configuration adds the API custom domain, OAuth KV and the public-fetch compatibility flag required by CIMD.
See [Cloudflare MCP OAuth rollout](cloudflare.md#mcp-oauth-on-the-fork).

## CI-only GitHub Actions

The fork keeps `.github/workflows/ci.yml` active and unchanged.
All eight other upstream workflow files have `.disable` appended to their filenames, with their contents unchanged: `build-binary.yml`, `pr-maintainer-edits.yml`, `publish-docker.yml`, `publish-github-release.yml`, `publish-helm.yml`, `publish-npm.yml`, `release.yml`, and `star-history.yml`.
GitHub Actions only discovers workflow files ending in `.yml` or `.yaml`, so these renamed files do not run in the fork.
This avoids upstream-specific publishing credentials, trusted-publishing identities, external runner requirements, and unwanted release or repository-maintenance automation while retaining the upstream definitions for comparison.
CI continues to run lint, formatting, typechecking, and tests on pull requests and pushes to `main`; binary builds, package/image/chart publishing, releases, PR-maintainer comments, and star-history commits are disabled.
Manual Cloudflare deployment commands are unchanged.
When synchronizing upstream, preserve this filename policy and disable any newly added non-CI workflows instead of adapting them to the fork.

## Buffered native HTTP adapter and CLI compatibility

The fork adds `/v1/passthrough/:service/*` alongside the existing envelope-based `/v1/proxy/:service` route.
It reuses runtime authentication, proxy and connection grants, stored credentials, policy snapshots, provider dispatch, and SSRF-guarded egress, but accepts native HTTP method/path/query/text body and returns native buffered status/body.
The intended consumer is the official Monid CLI using a gateway base URL, without a local HTTP relay.
The adapter supports UTF-8 requests without adding a request size cap, MIME/charset whitelist, or duplicate method/path validation beyond the existing proxy.
It does not support streaming, upgrades, non-UTF-8 or compressed requests, arbitrary destinations, cookie sessions, or byte-identical transport headers.
Gateway-owned CSP sandbox and nosniff headers prevent upstream active content from becoming a same-origin application.
Local provider proxy executions also gain a real correlated execution UUID and `meta.service`, fixing the official `oo` CLI's required response metadata without changing the existing envelope payload.
Maintained regression coverage exercises native forwarding, grants, provider boundaries, unsafe inputs, active-content headers, and legacy envelope behavior.
See [runtime API](runtime-api.md#buffered-native-http-passthrough) and [Monid integration](monid.md#native-cli-through-the-gateway) for the contract and live-verification limitations.

## Existing committed differences retained in the fork

### Personal Cloudflare deployment configuration

- Source commit: [`bb84e96c9269b24570a47e14584aa0ee67bed6d8`](https://github.com/totto2727-org/open-connector/commit/bb84e96c9269b24570a47e14584aa0ee67bed6d8), `chore: configure personal Cloudflare deployment`.
- Changed file: `wrangler.jsonc`, a fork-only, tracked deployment configuration.
- Purpose: configure the personal Worker, static assets, observability, D1 migrations, and the selected transit-file storage backend.
- Upstream uses an example configuration and an ignored local configuration instead of this tracked personal configuration.
- The configured D1 and storage identifiers are deployment-specific, not API credentials; secrets must continue to use the runtime's secret-management mechanism and must not be added to this file.
- Retain this file when synchronizing upstream, and review new upstream binding or migration requirements before deploying.

### Cloudflare Access for the Web Console

The fork uses Cloudflare Access for the Worker Web Console and administrator APIs.
The Worker-specific assertion verifier is in `src/server/cloudflare/access-admin.ts` and checks the console origin for mutations.
The console uses the existing `POST /v1/actions/:actionId` endpoint with its Access session and matching Origin header.
The Worker requires an issued API key for that endpoint on external origins.
The fork's `wrangler.jsonc` declares the protected console origin and runs the Worker before static assets so an alternate Worker URL cannot bypass the console check.
Outside the console action runner, Worker runtime endpoints require issued keys from D1, including when there are no keys.
The Worker has no static admin or runtime bearer binding.
Node retains the upstream bearer behavior.
See [Cloudflare Access deployment](cloudflare-access.md) for rollout and verification.

### Cloudflare script selection

- Source commit: [`0072c4301225a21a7308c5d22f77260a4db3886a`](https://github.com/totto2727-org/open-connector/commit/0072c4301225a21a7308c5d22f77260a4db3886a), `wip`.
- Changed file: `package.json`.
- `dev:cloudflare` and `deploy:cloudflare` omit upstream's `--config wrangler.local.jsonc` flag, so Wrangler selects the fork's tracked `wrangler.jsonc` by default.
- Package-manager selection follows upstream without a fork-only `devEngines.packageManager` version requirement.

### Compatible dependency ranges

- Changed files: `package.json` and `package-lock.json`.
- The fork uses `@types/bun: ^1.4.0` instead of an exact dependency requirement so compatible releases remain eligible.
- The lockfile retains the concrete resolved version and integrity for reproducible installs.
- Version-specific lifecycle-script approvals remain unchanged because they describe execution trust boundaries, not dependency update constraints.
- This dependency policy does not change provider runtime source or deployment behavior.

### Automatic D1 migrations before Cloudflare deployment

- Changed files: `package.json` and `docs/cloudflare.md`.
- `migrate:cloudflare` independently applies pending migrations to the remote `open-connector` D1 database using the fork's tracked `wrangler.jsonc`.
- The migration command sets `CI=true` to accept Wrangler's migration confirmation automatically; declining its interactive prompt otherwise returns a successful exit code without applying migrations.
- `deploy:cloudflare` runs `migrate:cloudflare` before catalog generation, Web Console build, asset copying, and Worker deployment.
- The commands are chained with `&&`, so migration failure prevents the new Worker from being deployed against an outdated database schema.
- This is a fork-local deployment safeguard, not a migration requirement introduced by adding a provider.

### History-only synchronization commits

- [`c91a6300`](https://github.com/totto2727-org/open-connector/commit/c91a6300), `chore: merge upstream main through 28b7579c`, was already present locally before the fork was created.
- [`88b8488b761727d2319bb460817694da97288da9`](https://github.com/totto2727-org/open-connector/commit/88b8488b761727d2319bb460817694da97288da9) merges the recorded upstream baseline while preserving both existing customization commits.
- These merge commits retain provenance and incorporate upstream changes; they are not additional fork features.
- Immediately after this synchronization, the surviving file differences against the recorded upstream baseline were `package.json` and `wrangler.jsonc` only.

## FateDB instance provider

The fork adds `src/providers/fatedb/definition.ts` and `executors.ts` because upstream has no provider for the user's Cloudflare Access-protected FateDB instance.
The connection stores a Cloudflare Access service token (`CF-Access-Client-Id` and `CF-Access-Client-Secret`) and an optional instance URL defaulting to `https://fatedb.totto2727.dev`, validates them with `GET /api/instance`, and injects the saved service token headers for `/api` and `/mcp` requests.
The provider uses shared lazy loading, credential storage, proxy execution, and SSRF-guarded egress without changing FateDB or upstream shared runtime behavior.
Private-network access remains deployment-gated, unsafe local targets remain blocked, and redirects are rejected.
The provider has no Actions, OAuth flow, or console static-asset exposure.
Provider regressions and a headless runtime integration test cover connection validation, normal and native proxy calls, header injection, secret redaction, and unsafe targets.
See [FateDB connection and proxy usage](fatedb.md).

## Projektor backend provider

The fork adds `src/providers/projektor/definition.ts` and `executors.ts` because upstream has no provider for the user's Projektor backend.
The connection stores a backend URL and an API token, validates them with `GET /auth/me`, and injects the saved token as Bearer authentication for `/api` requests and identity checks.
The provider uses shared lazy loading, credential storage, proxy execution, and SSRF-guarded egress without changing Projektor or upstream shared runtime behavior.
Private-network access remains deployment-gated, unsafe local targets remain blocked, and redirects are rejected.
The provider has no Actions, OAuth flow, token-management routes, or streaming MCP support.
Provider regressions and a headless runtime integration test cover connection validation, normal and native proxy calls, credential isolation, workspace headers, and unsafe targets.
See [Projektor connection and proxy usage](projektor.md).
Deployment of the synchronized runtime also requires upstream migration `0018_connection_retirement.sql`; the fork's deployment command applies pending migrations before deployment.

## Monid-only provider addition

| Fork-only path                          | Purpose                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/providers/monid/definition.ts`     | API-key-only provider metadata with no Actions                                                                           |
| `src/providers/monid/executors.ts`      | Authenticated `/v1` Proxy and API-key validation through Monid's `whoami` endpoint                                       |
| `src/providers/monid/executors.test.ts` | Maintained regression coverage for credentials, request forwarding, response semantics, and provider-specific boundaries |
| `docs/monid.md`                         | Usage, API coverage, security boundaries, limitations, and official sources                                              |
| `docs/upstream-differences.md`          | This committed upstream-divergence reference                                                                             |

The provider uses OpenConnector's shared Proxy runtime rather than modifying Marketplace discovery, transport semantics, or shared provider infrastructure.
Generated Catalog and Registry files remain generated and untracked, and must not be included in the pull request.
OpenCode Go is intentionally excluded from this fork change.
The earlier local experiment under the virtual workspace's `tmp/` is not part of this independent repository or its committed differences.
See [Monid provider](monid.md) for the exact API coverage and the distinction between the API-key HTTP API and other Monid surfaces.

## Reproduce and maintain the comparison

Run these commands inside the independent `open-connector` repository:

```bash
git fetch upstream
git diff --name-status upstream/main HEAD
git diff upstream/main HEAD -- package.json wrangler.jsonc src/providers/monid docs/monid.md docs/upstream-differences.md
git log --oneline --no-merges upstream/main..HEAD
```

Use the fixed upstream SHA below to reproduce this document's original baseline after `upstream/main` advances:

```bash
git diff --name-status 0535653ace7338adb346ccf564458eb7a57bdefd HEAD
git diff 0535653ace7338adb346ccf564458eb7a57bdefd HEAD -- package.json wrangler.jsonc
git log --oneline 0535653ace7338adb346ccf564458eb7a57bdefd..HEAD
```

These are two-endpoint comparisons of committed trees, so they include all surviving committed customizations rather than only an uncommitted working-tree diff or the latest pull request.
When synchronizing a new upstream baseline or adding/removing a fork-only feature, update the baseline, retained differences, and file inventory here in the same change.
Preserve historical commits without rewriting or force-pushing the fork merely to make its history look identical to upstream.
