import type { ProviderHttpAttempt } from "../core/provider-http-dispatch.ts";
import type { ConnectorRuntime, ConnectorRuntimeOptions } from "./connector-runtime.ts";

import { serve } from "@hono/node-server";
import { execFile, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createConnectorRuntime } from "./connector-runtime.ts";
import { AesGcmSecretCodec } from "./secrets/secret-codec.ts";
import { SqliteRuntimeDatabase } from "./storage/sqlite/runtime-store.ts";

let runtime: ConnectorRuntime | undefined;
const directories: string[] = [];
const publicOrigin = "https://host.example/connector";

afterEach(async () => {
  await runtime?.close();
  runtime = undefined;
  vi.unstubAllGlobals();
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("headless runtime", () => {
  it("connects a FateDB instance and proxies /api and /mcp with Cloudflare Access headers without exposing the secret", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ name: "fatedb", version: "0.12.0", hostname: "fatedb.totto2727.dev" }))
      .mockResolvedValueOnce(Response.json({ graphs: ["default"] }))
      .mockResolvedValueOnce(Response.json({ jsonrpc: "2.0", id: 1, result: { tools: [] } }))
      .mockResolvedValueOnce(Response.json({ name: "fatedb" }));
    vi.stubGlobal("fetch", fetcher);
    runtime = await createConnectorRuntime(await fixture(["fatedb"]));
    const connected = await request("/v1/connections/fatedb/connect/api-key", {
      apiKey: "fatedb-service-token-secret",
      extra: { clientId: "fatedb-service-token-id.access" },
    });
    expect(connected.status).toBe(200);
    const connection = await connected.json();
    expect(connection).toMatchObject({ success: true });
    expect(JSON.stringify(connection)).not.toContain("fatedb-service-token-secret");
    const connectionId = connection.data.id;
    const proxiedApi = await runtime.fetch(
      new Request(`${publicOrigin}/v1/proxy/fatedb`, {
        method: "POST",
        headers: {
          authorization: "Bearer runtime-token",
          "content-type": "application/json",
          "x-oo-connector-app-id": connectionId,
        },
        body: JSON.stringify({ endpoint: "/api/graphs", method: "GET" }),
      }),
    );
    expect(proxiedApi.status, await proxiedApi.clone().text()).toBe(200);
    expect(await proxiedApi.json()).toMatchObject({
      success: true,
      data: { status: 200, data: { graphs: ["default"] } },
      meta: { service: "fatedb", executionId: expect.any(String) },
    });
    const proxiedMcp = await runtime.fetch(
      new Request(`${publicOrigin}/v1/proxy/fatedb`, {
        method: "POST",
        headers: {
          authorization: "Bearer runtime-token",
          "content-type": "application/json",
          "x-oo-connector-app-id": connectionId,
        },
        body: JSON.stringify({
          endpoint: "/mcp",
          method: "POST",
          body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
        }),
      }),
    );
    expect(proxiedMcp.status, await proxiedMcp.clone().text()).toBe(200);
    expect(await proxiedMcp.json()).toMatchObject({
      success: true,
      data: { status: 200, data: { jsonrpc: "2.0", id: 1, result: { tools: [] } } },
    });
    const native = await runtime.fetch(
      new Request(`${publicOrigin}/v1/passthrough/fatedb/api/instance`, {
        headers: {
          authorization: "Bearer runtime-token",
          "x-oo-connector-app-id": connectionId,
        },
      }),
    );
    expect(native.status).toBe(200);
    expect(await native.json()).toEqual({ name: "fatedb" });
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "https://fatedb.totto2727.dev/api/instance",
      "https://fatedb.totto2727.dev/api/graphs",
      "https://fatedb.totto2727.dev/mcp",
      "https://fatedb.totto2727.dev/api/instance",
    ]);
    for (const [, init] of fetcher.mock.calls) {
      const headers = new Headers(init?.headers);
      expect(headers.get("cf-access-client-id")).toBe("fatedb-service-token-id.access");
      expect(headers.get("cf-access-client-secret")).toBe("fatedb-service-token-secret");
    }
  });
  it("connects a Projektor backend and proxies its API without exposing the saved token", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ user: { id: "user-1", name: "Alice" } }))
      .mockResolvedValueOnce(Response.json({ workspaces: [{ slug: "example" }] }))
      .mockResolvedValueOnce(Response.json({ issues: [] }));
    vi.stubGlobal("fetch", fetcher);
    runtime = await createConnectorRuntime(await fixture(["projektor"]));
    const connected = await request("/v1/connections/projektor/connect/api-key", {
      apiKey: "projektor-secret-token",
      extra: { baseUrl: "https://projektor.example.com/api/" },
    });
    expect(connected.status).toBe(200);
    const connection = await connected.json();
    expect(connection).toMatchObject({ success: true });
    expect(JSON.stringify(connection)).not.toContain("projektor-secret-token");
    const connectionId = connection.data.id;
    const proxied = await runtime.fetch(
      new Request(`${publicOrigin}/v1/proxy/projektor`, {
        method: "POST",
        headers: {
          authorization: "Bearer runtime-token",
          "content-type": "application/json",
          "x-oo-connector-app-id": connectionId,
        },
        body: JSON.stringify({ endpoint: "/api/workspaces", method: "GET" }),
      }),
    );
    expect(proxied.status, await proxied.clone().text()).toBe(200);
    expect(await proxied.json()).toMatchObject({
      success: true,
      data: { status: 200, data: { workspaces: [{ slug: "example" }] } },
      meta: { service: "projektor", executionId: expect.any(String) },
    });
    const native = await runtime.fetch(
      new Request(`${publicOrigin}/v1/passthrough/projektor/api/issues?limit=1`, {
        headers: {
          authorization: "Bearer runtime-token",
          "x-workspace-slug": "example",
          "x-oo-connector-app-id": connectionId,
        },
      }),
    );
    expect(native.status).toBe(200);
    expect(await native.json()).toEqual({ issues: [] });
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "https://projektor.example.com/auth/me",
      "https://projektor.example.com/api/workspaces",
      "https://projektor.example.com/api/issues?limit=1",
    ]);
    for (const [, init] of fetcher.mock.calls) {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer projektor-secret-token");
    }
    expect(new Headers(fetcher.mock.calls[2]?.[1]?.headers).get("x-workspace-slug")).toBe("example");
  });
  it(
    "streams Git packs through the gateway and enforces repository and token grants",
    { timeout: 30_000 },
    async () => {
      const options = await fixture();
      const gitRoot = join(options.dataDir, "../git");
      const seed = join(gitRoot, "seed");
      const clone = join(gitRoot, "clone");
      const upstreamRepo = join(gitRoot, "owner/repo.git");
      const git = promisify(execFile);
      const env = {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_TERMINAL_PROMPT: "0",
      };
      const runGit = (...args: string[]) =>
        git("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", ...args], { env });
      await mkdir(join(gitRoot, "owner"), { recursive: true });
      await runGit("init", "--initial-branch=main", seed);
      await runGit("-C", seed, "commit", "--allow-empty", "-m", "seed");
      await runGit("clone", "--bare", seed, upstreamRepo);
      await runGit("-C", upstreamRepo, "config", "http.receivepack", "true");
      const initial = (await runGit("-C", seed, "rev-parse", "HEAD")).stdout.trim();

      vi.stubGlobal("fetch", async () => Response.json({ id: 1, login: "fixture-account" }));
      runtime = await createConnectorRuntime(options);
      const connection = await request("/v1/connections/github/connect/api-key", { apiKey: "fixture-secret" });
      expect(connection.status).toBe(200);
      const connectionId = (await connection.json()).data.id as string;
      const makeToken = async (name: string, allowedProxies: string[], allowedConnections = [connectionId]) => {
        const response = await request("/api/runtime-tokens", { name, allowedProxies, allowedConnections });
        expect(response.status).toBe(200);
        return (await response.json()) as { token: string; record: { id: string } };
      };
      const writer = await makeToken("writer", ["github-git"]);
      const reader = await makeToken("reader", ["github-git"]);
      const unlisted = await makeToken("unlisted", ["github-git"]);
      const rest = await makeToken("rest", ["github"]);
      const otherConnection = await makeToken("other", ["github-git"], ["other"]);
      await runtime.close();
      runtime = await createConnectorRuntime({
        ...options,
        githubGitGrants: [
          { tokenId: writer.record.id, connectionId, repository: "owner/repo", access: "write" },
          { tokenId: reader.record.id, connectionId, repository: "owner/repo", access: "read" },
          { tokenId: rest.record.id, connectionId, repository: "owner/repo", access: "write" },
          { tokenId: otherConnection.record.id, connectionId, repository: "owner/repo", access: "write" },
        ],
      });
      const transport = vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input));
        expect(url.origin).toBe("https://github.com");
        expect(url.pathname).toMatch(/^\/owner\/repo\.git\/(?:info\/refs|git-upload-pack|git-receive-pack)$/);
        expect(init?.redirect).toBe("manual");
        const headers = new Headers(init?.headers);
        expect(headers.get("authorization")).toBe(
          `Basic ${Buffer.from("x-access-token:fixture-secret").toString("base64")}`,
        );
        expect(headers.has("cookie")).toBe(false);
        expect(headers.has("x-oo-connector-app-id")).toBe(false);
        const body = init?.body ? Buffer.from(await new Response(init.body).arrayBuffer()) : undefined;
        const backend = spawnSync("git", ["http-backend"], {
          input: body,
          maxBuffer: 8 * 1024 * 1024,
          env: {
            ...env,
            GIT_PROJECT_ROOT: gitRoot,
            GIT_HTTP_EXPORT_ALL: "1",
            PATH_INFO: url.pathname,
            QUERY_STRING: url.search.slice(1),
            REQUEST_METHOD: init?.method ?? "GET",
            CONTENT_TYPE: headers.get("content-type") ?? "",
            CONTENT_LENGTH: String(body?.length ?? 0),
            HTTP_CONTENT_ENCODING: headers.get("content-encoding") ?? "",
            HTTP_GIT_PROTOCOL: headers.get("git-protocol") ?? "",
            REMOTE_USER: "fixture-account",
          },
        });
        expect(backend.status, backend.stderr.toString()).toBe(0);
        const boundary = backend.stdout.indexOf("\r\n\r\n");
        expect(boundary).toBeGreaterThan(0);
        const responseHeaders = new Headers();
        for (const line of backend.stdout.subarray(0, boundary).toString().split("\r\n")) {
          const separator = line.indexOf(":");
          responseHeaders.append(line.slice(0, separator), line.slice(separator + 1).trim());
        }
        const status = Number(responseHeaders.get("status")?.split(" ")[0] ?? "200");
        return new Response(backend.stdout.subarray(boundary + 4), { status, headers: responseHeaders });
      });
      vi.stubGlobal("fetch", transport);

      const path = "/v1/git/github/owner/repo.git";
      const refs = "/info/refs?service=git-upload-pack";
      expect((await request(path + refs, undefined, "runtime-token")).status).toBe(401);
      expect((await request(path + refs, undefined, unlisted.token)).status).toBe(403);
      expect((await request(path + refs, undefined, rest.token)).status).toBe(403);
      expect((await request(path + refs, undefined, otherConnection.token)).status).toBe(403);
      expect((await request("/v1/git/github/owner/other.git" + refs, undefined, writer.token)).status).toBe(403);
      expect((await request(path + refs + "&service=git-receive-pack", undefined, writer.token)).status).toBe(400);
      expect((await request(path + "/info/refs?service=git-receive-pack", undefined, reader.token)).status).toBe(403);
      expect((await request(path + "/git-receive-pack", {}, reader.token)).status).toBe(403);
      expect((await request("/v1/passthrough/github/user", undefined, writer.token)).status).toBe(403);
      expect(transport).not.toHaveBeenCalled();

      const redirect = Response.redirect("https://example.test/redirect", 307);
      transport.mockResolvedValueOnce(redirect);
      const rejected = await request(path + refs, undefined, writer.token);
      expect(rejected.status).toBe(502);
      expect(rejected.headers.get("location")).toBeNull();
      expect(transport).toHaveBeenCalledOnce();

      const local = serve({ fetch: runtime.fetch, hostname: "127.0.0.1", port: 0 });
      try {
        await new Promise<void>((ready, fail) => {
          local.once("listening", ready);
          local.once("error", fail);
        });
        const address = local.address();
        if (!address || typeof address === "string") throw new Error("Missing Git fixture listener.");
        const remote = `http://127.0.0.1:${address.port}/connector${path}`;
        const withToken = (token: string, ...args: string[]) =>
          runGit(
            "-c",
            `http.${remote}.extraHeader=Authorization: Bearer ${token}`,
            "-c",
            "http.followRedirects=false",
            ...args,
          );
        expect((await withToken(reader.token, "ls-remote", remote, "HEAD")).stdout.trim()).toBe(`${initial}\tHEAD`);
        await withToken(reader.token, "clone", remote, clone);
        await runGit("-C", seed, "switch", "-c", "gateway-test");
        await withToken(writer.token, "-C", seed, "push", remote, "HEAD:refs/heads/gateway-test");

        const contents = randomBytes(2 * 1024 * 1024);
        await writeFile(join(seed, "binary.dat"), contents);
        await runGit("-C", seed, "add", "binary.dat");
        await runGit("-C", seed, "commit", "-m", "binary fixture");
        const tip = (await runGit("-C", seed, "rev-parse", "HEAD")).stdout.trim();
        await expect(
          withToken(reader.token, "-C", seed, "push", remote, "HEAD:refs/heads/gateway-test"),
        ).rejects.toThrow(/403/);
        await withToken(writer.token, "-C", seed, "push", remote, "HEAD:refs/heads/gateway-test");
        expect((await withToken(reader.token, "ls-remote", remote, "refs/heads/gateway-test")).stdout.trim()).toBe(
          `${tip}\trefs/heads/gateway-test`,
        );
        await withToken(reader.token, "-C", clone, "fetch", "origin", "gateway-test");
        await runGit("-C", clone, "checkout", "--detach", "FETCH_HEAD");
        expect((await readFile(join(clone, "binary.dat"))).equals(contents)).toBe(true);
        expect((await runGit("-C", upstreamRepo, "rev-parse", "refs/heads/main")).stdout.trim()).toBe(initial);
      } finally {
        await new Promise<void>((done, fail) => local.close((error) => (error ? fail(error) : done())));
      }
    },
  );

  it.each([45, undefined])(
    "preserves console and runtime denial formats with retry delay %s",
    async (retryAfterSeconds) => {
      const fetcher = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetcher);
      runtime = await createConnectorRuntime({
        ...(await fixture()),
        providerHttpDispatch: { beforeAttempt: () => ({ allow: false, retryAfterSeconds }) },
      });
      const consoleResponse = await request(
        "/api/connections/github",
        { authType: "api_key", values: { apiKey: "fixture-secret" } },
        "admin-token",
        "PUT",
      );
      const runtimeResponse = await request("/v1/connections/github/connect/api-key", { apiKey: "fixture-secret" });
      for (const response of [consoleResponse, runtimeResponse]) {
        expect(response.status).toBe(429);
        expect(response.headers.get("Retry-After")).toBe(
          retryAfterSeconds === undefined ? null : String(retryAfterSeconds),
        );
      }
      expect(await consoleResponse.json()).toEqual({
        error: { code: "rate_limited", message: "Provider HTTP dispatch is temporarily unavailable." },
      });
      expect(await runtimeResponse.json()).toMatchObject({
        success: false,
        errorCode: "rate_limited",
        message: "Provider HTTP dispatch is temporarily unavailable.",
      });
      expect(fetcher).not.toHaveBeenCalled();
      expect((await (await request("/v1/connections")).json()).data).toEqual([]);
    },
  );

  it.each([
    ["oauth", "https://host.example/settings/connections"],
    ["credential_validation", "https://host.example/settings/connections"],
    ["oauth", undefined],
    ["credential_validation", undefined],
  ])("completes a denied %s connection request with return URI %s", async (operation, returnUri) => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ access_token: "fixture-access-token", token_type: "bearer", scope: "read:user" }),
    );
    vi.stubGlobal("fetch", fetcher);
    runtime = await createConnectorRuntime({
      ...(await fixture()),
      providerHttpDispatch: {
        beforeAttempt: (attempt) =>
          attempt.context.operation === operation ? { allow: false, retryAfterSeconds: 45 } : { allow: true },
      },
    });
    expect(
      (
        await request(
          "/api/oauth/configs/github",
          { clientId: "fixture-client", clientSecret: "fixture-secret" },
          "admin-token",
          "PUT",
        )
      ).status,
    ).toBe(200);
    const started = await request("/v1/connections/github/connect", { returnUri });
    expect(started.status).toBe(200);
    const attempt = (await started.json()).data;
    const state = new URL(attempt.authorizationUrl).searchParams.get("state")!;
    const path = `/oauth/callback?state=${encodeURIComponent(state)}&code=fixture-code`;
    const callback = await request(path);
    if (returnUri) {
      expect(callback.status).toBe(302);
      const returned = new URL(callback.headers.get("location")!);
      expect(`${returned.origin}${returned.pathname}`).toBe(returnUri);
      expect(Object.fromEntries(returned.searchParams)).toEqual({
        status: "error",
        service: "github",
        code: "rate_limited",
        message: "Provider HTTP dispatch is temporarily unavailable.",
      });
    } else {
      expect(callback.status).toBe(400);
      expect(await callback.json()).toEqual({
        error: { code: "rate_limited", message: "Provider HTTP dispatch is temporarily unavailable." },
      });
    }
    expect(callback.headers.get("Retry-After")).toBeNull();
    const completed = await request(`/v1/connection-requests/${attempt.connectionRequestId}`);
    expect((await completed.json()).data).toMatchObject({ status: "failed", errorCode: "rate_limited" });
    expect((await (await request("/v1/connections")).json()).data).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(operation === "oauth" ? 0 : 1);
    const replay = await request(path);
    expect(replay.status).toBe(400);
    expect(await replay.json()).toMatchObject({ error: { code: "invalid_oauth_state" } });
  });

  it("preserves dispatch denial for OAuth authorizations without a connection request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);
    runtime = await createConnectorRuntime({
      ...(await fixture()),
      providerHttpDispatch: { beforeAttempt: () => ({ allow: false, retryAfterSeconds: 45 }) },
    });
    await request(
      "/api/oauth/configs/github",
      { clientId: "fixture-client", clientSecret: "fixture-secret" },
      "admin-token",
      "PUT",
    );
    const started = await request("/api/oauth/authorizations", { service: "github" });
    expect(started.status).toBe(200);
    const { state } = await started.json();
    const callback = await request(`/oauth/callback?state=${encodeURIComponent(state)}&code=fixture-code`);
    expect(callback.status).toBe(429);
    expect(callback.headers.get("Retry-After")).toBe("45");
    expect(await callback.json()).toEqual({
      error: { code: "rate_limited", message: "Provider HTTP dispatch is temporarily unavailable." },
    });
    expect(fetcher).not.toHaveBeenCalled();
    expect((await (await request("/v1/connections")).json()).data).toEqual([]);
  });

  it("preserves admission denial after a real provider remaps it into validation and transport errors", async () => {
    let deny = false;
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ credit_balance: 100 }));
    vi.stubGlobal("fetch", fetcher);
    runtime = await createConnectorRuntime({
      ...(await fixture(["ninjapear"])),
      providerHttpDispatch: {
        beforeAttempt: () => (deny ? { allow: false, retryAfterSeconds: 62 } : { allow: true }),
      },
    });
    expect((await request("/v1/connections/ninjapear/connect/api-key", { apiKey: "fixture-secret" })).status).toBe(200);
    const accounts = (await (await request("/v1/apps", undefined, "runtime-token")).json()).data;
    deny = true;
    const executed = await runtime.fetch(
      new Request(`${publicOrigin}/v1/actions/ninjapear.get_credit_balance`, {
        method: "POST",
        headers: {
          authorization: "Bearer runtime-token",
          "content-type": "application/json",
          "x-oo-connector-alias": accounts[0].alias,
        },
        body: JSON.stringify({ input: {} }),
      }),
    );
    const validated = await request("/v1/connections/ninjapear/connect/api-key", { apiKey: "another-secret" });
    for (const response of [executed, validated]) {
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("62");
      expect(await response.json()).toMatchObject({ errorCode: "rate_limited" });
    }
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("binds resolved connection authority and exposes dispatch denial as 429 on action, proxy and validation routes", async () => {
    const attempts: ProviderHttpAttempt[] = [];
    let deny = false;
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ id: 1, login: "fixture-account" }));
    vi.stubGlobal("fetch", fetcher);
    runtime = await createConnectorRuntime({
      ...(await fixture()),
      providerHttpDispatch: {
        bindAuthority: (context) => ({ workspaceId: "host-workspace", connectionLineageId: context.connectionId }),
        beforeAttempt: (attempt) => {
          attempts.push(attempt);
          return deny ? { allow: false, retryAfterSeconds: 45 } : { allow: true };
        },
      },
    });
    const saved = await request("/v1/connections/github/connect/api-key", { apiKey: "fixture-secret" });
    expect(saved.status).toBe(200);
    const connection = (await saved.json()).data;
    expect(attempts[0]?.context).toMatchObject({ operation: "credential_validation", service: "github" });
    const accounts = (await (await request("/v1/apps", undefined, "runtime-token")).json()).data;
    deny = true;
    for (const [route, body] of [
      ["/v1/actions/github.get_current_user", { input: {}, connectionId: "untrusted" }],
      ["/v1/proxy/github", { method: "GET", endpoint: "/user", connectionId: "untrusted" }],
    ] as const) {
      const response = await runtime.fetch(
        new Request(`${publicOrigin}${route}`, {
          method: "POST",
          headers: {
            authorization: "Bearer runtime-token",
            "content-type": "application/json",
            "x-oo-connector-alias": accounts[0].alias,
          },
          body: JSON.stringify(body),
        }),
      );
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("45");
      expect(await response.json()).toMatchObject({ errorCode: "rate_limited" });
      expect(attempts.at(-1)?.context.connectionId).toBe(connection.id);
      expect(attempts.at(-1)?.context.connectionName).toBe(accounts[0].alias);
      expect(attempts.at(-1)?.authority).toMatchObject({
        workspaceId: "host-workspace",
        connectionLineageId: connection.id,
      });
    }
    const refused = await request("/v1/connections/github/connect/api-key", {
      apiKey: "another-secret",
    });
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("45");
    expect(fetcher).toHaveBeenCalledOnce();
    expect(JSON.stringify(attempts)).not.toMatch(/fixture-secret|another-secret|untrusted/);
  });
  it("serves the existing connection and action contracts under a host mount without a dashboard", async () => {
    const options = await fixture();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ id: 1, login: "fixture-account", name: "Fixture Account" })),
    );
    runtime = await createConnectorRuntime(options);
    expect((await request("/v1/health", undefined, "runtime-token")).status).toBe(200);
    expect((await request("/")).status).toBe(404);
    expect((await request("/docs")).status).toBe(404);
    const missing = await request("/api/nope");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: { code: "not_found", message: "Not found." } });
    expect((await runtime.fetch(new Request("https://host.example/unrelated"))).status).toBe(404);
    expect((await request("/v1/connections", undefined, "runtime-token")).status).toBe(401);

    const saved = await request("/v1/connections/github/connect/api-key", { apiKey: "fixture-provider-secret" });
    expect(saved.status).toBe(200);
    const connection = (await saved.json()).data;
    expect(JSON.stringify(connection)).not.toContain("fixture-provider-secret");
    const accounts = await (await request("/v1/apps", undefined, "runtime-token")).json();
    const alias = accounts.data[0].alias;
    const executed = await runtime.fetch(
      new Request(`${publicOrigin}/v1/actions/github.get_current_user`, {
        method: "POST",
        headers: {
          authorization: "Bearer runtime-token",
          "content-type": "application/json",
          "x-oo-connector-alias": alias,
        },
        body: JSON.stringify({ input: {} }),
      }),
    );
    expect(executed.status).toBe(200);
    expect((await executed.json()).data).toMatchObject({ login: "fixture-account" });
    await runtime.close();
    expect(
      (await readFile(join(options.dataDir, "connect.sqlite"))).includes(Buffer.from("fixture-provider-secret")),
    ).toBe(false);

    runtime = await createConnectorRuntime({ ...options, apiReference: true });
    expect((await (await request("/v1/connections")).json()).data[0].id).toBe(connection.id);
    const docs = await request("/docs");
    expect(docs.status).toBe(200);
    const reference = await docs.text();
    expect(reference).toContain("/connector/openapi.json");
    expect(reference).not.toContain(`${publicOrigin}/openapi.json`);
  });

  it("derives the provider callback from the host URL and honors the host return URI", async () => {
    runtime = await createConnectorRuntime(await fixture());
    const setupResponse = await request("/v1/providers/github/setup");
    expect(setupResponse.headers.get("cache-control")).toBe("no-store");
    const setup = (await setupResponse.json()).data;
    expect(setup.oauthClient).toMatchObject({
      configured: false,
      expectedRedirectUri: `${publicOrigin}/oauth/callback`,
      missingFields: ["clientId", "clientSecret"],
    });
    const dashboard = await (await request("/api/providers")).json();
    expect(dashboard[0].setup).toEqual(setup.auth);
    expect(JSON.stringify(setup)).not.toMatch(/authorizationUrl|tokenUrl|tokenEndpointAuthMethod/);
    expect((await request("/v1/providers/github/setup", undefined, "runtime-token")).status).toBe(401);
    expect((await request("/v1/providers/missing/setup")).status).toBe(404);
    const configured = await request(
      "/api/oauth/configs/github",
      { clientId: "fixture-client", clientSecret: "fixture-secret" },
      "admin-token",
      "PUT",
    );
    expect(configured.status).toBe(200);
    expect((await configured.json()).expectedRedirectUri).toBe(`${publicOrigin}/oauth/callback`);
    const savedSetup = await (await request("/v1/providers/github/setup")).json();
    expect(savedSetup.data.oauthClient).toMatchObject({ configured: true, missingFields: [] });
    expect(JSON.stringify(savedSetup)).not.toMatch(/fixture-client|fixture-secret/);
    const started = await request("/v1/connections/github/connect", {
      returnUri: "https://host.example/settings/connections",
    });
    expect(started.status).toBe(200);
    const attempt = (await started.json()).data;
    const authorization = new URL(attempt.authorizationUrl);
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${publicOrigin}/oauth/callback`);
    const callback = await request(
      `/oauth/callback?state=${encodeURIComponent(authorization.searchParams.get("state")!)}&error=access_denied`,
    );
    expect(callback.status).toBe(302);
    const returned = new URL(callback.headers.get("location")!);
    expect(`${returned.origin}${returned.pathname}`).toBe("https://host.example/settings/connections");
    expect((await (await request(`/v1/connection-requests/${attempt.connectionRequestId}`)).json()).data.status).toBe(
      "failed",
    );
  });

  it("carries a configured redirect URI override through setup, the authorize URL and the code exchange", async () => {
    runtime = await createConnectorRuntime(await fixture());
    expect((await (await request("/v1/providers/github/setup")).json()).data.oauthClient).toMatchObject({
      expectedRedirectUri: `${publicOrigin}/oauth/callback`,
    });
    const refused = await request(
      "/api/oauth/configs/github",
      { clientId: "fixture-client", clientSecret: "fixture-secret", redirectUri: "oauth/callback" },
      "admin-token",
      "PUT",
    );
    expect(refused.status).toBe(400);
    await expect(refused.json()).resolves.toMatchObject({ error: { code: "invalid_input" } });
    const configured = await request(
      "/api/oauth/configs/github",
      { clientId: "fixture-client", clientSecret: "fixture-secret", redirectUri: "app://oauth/callback" },
      "admin-token",
      "PUT",
    );
    expect(configured.status).toBe(200);
    const setup = (await (await request("/v1/providers/github/setup")).json()).data;
    // The setup block reports only the effective redirect; the override itself stays on the admin config API.
    expect(setup.oauthClient).toEqual({
      configured: true,
      customClientAvailable: false,
      expectedRedirectUri: "app://oauth/callback",
      missingFields: [],
    });
    expect(JSON.stringify(setup)).not.toMatch(/fixture-client|fixture-secret/);

    const started = await request("/v1/connections/github/connect", {
      returnUri: "https://host.example/settings/connections",
    });
    expect(started.status).toBe(200);
    const attempt = (await started.json()).data;
    const authorization = new URL(attempt.authorizationUrl);
    expect(authorization.searchParams.get("redirect_uri")).toBe("app://oauth/callback");

    // The callback route is unchanged: the app that owns the scheme forwards the
    // provider's query here, and the exchange repeats the registered redirect.
    const fetcher = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) =>
      String(url).includes("/login/oauth/access_token")
        ? Response.json({ access_token: "fixture-access-token", token_type: "bearer", scope: "read:user" })
        : Response.json({ id: 1, login: "fixture-account", name: "Fixture Account" }),
    );
    vi.stubGlobal("fetch", fetcher);
    const callback = await request(
      `/oauth/callback?state=${encodeURIComponent(authorization.searchParams.get("state")!)}&code=fixture-code`,
    );
    expect(callback.status).toBe(302);
    expect(new URL(callback.headers.get("location")!).searchParams.get("status")).toBe("success");
    const exchange = fetcher.mock.calls.find(([url]) => String(url).includes("/login/oauth/access_token"));
    expect(new URLSearchParams(String(exchange?.[1]?.body)).get("redirect_uri")).toBe("app://oauth/callback");
    expect((await (await request(`/v1/connection-requests/${attempt.connectionRequestId}`)).json()).data.status).toBe(
      "connected",
    );
  });

  it("aborts active provider calls before closing storage and rejects requests after close", async () => {
    runtime = await createConnectorRuntime(await fixture());
    vi.stubGlobal("fetch", async () => Response.json({ id: 1, login: "fixture-account" }));
    expect((await request("/v1/connections/github/connect/api-key", { apiKey: "fixture-secret" })).status).toBe(200);
    let started!: () => void;
    const ready = new Promise<void>((done) => {
      started = done;
    });
    let aborted = false;
    vi.stubGlobal(
      "fetch",
      (input: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_done, fail) => {
          new Request(input, init).signal.addEventListener(
            "abort",
            () => {
              aborted = true;
              fail(new DOMException("Cancelled", "AbortError"));
            },
            { once: true },
          );
          started();
        }),
    );
    const accounts = (await (await request("/v1/apps", undefined, "runtime-token")).json()).data;
    const running = runtime.fetch(
      new Request(`${publicOrigin}/v1/proxy/github`, {
        method: "POST",
        headers: {
          authorization: "Bearer runtime-token",
          "content-type": "application/json",
          "x-oo-connector-alias": accounts[0].alias,
        },
        body: JSON.stringify({ method: "GET", endpoint: "/user" }),
      }),
    );
    await Promise.race([
      ready,
      running.then(async (response) => {
        throw new Error(await response.text());
      }),
    ]);
    const firstClose = runtime.close();
    expect(runtime.close()).toBe(firstClose);
    await firstClose;
    expect(aborted).toBe(true);
    expect((await running).ok).toBe(false);
    expect((await request("/v1/health", undefined, "runtime-token")).status).toBe(503);
  });

  it("allows one active runtime and releases the slot on initialization failure or close", async () => {
    const options = await fixture();
    await expect(createConnectorRuntime({ ...options, publicOrigin: "file:///bad" })).rejects.toThrow("publicOrigin");
    await expect(createConnectorRuntime({ ...options, transitFiles: { maxBytes: 0 } })).rejects.toThrow("maxBytes");
    runtime = await createConnectorRuntime(options);
    await expect(createConnectorRuntime(options)).rejects.toThrow("Only one");
    await runtime.close();
    runtime = await createConnectorRuntime(options);
    expect((await request("/v1/health", undefined, "runtime-token")).status).toBe(200);
  });
});

it("starts persisted cleanup without HTTP traffic and waits for its abort on close", async () => {
  const options = await fixture();
  await mkdir(options.dataDir, { recursive: true });
  const codec = new AesGcmSecretCodec(options.encryptionKey!);
  let database = new SqliteRuntimeDatabase(join(options.dataDir, "connect.sqlite"), { secretCodec: codec });
  await database.saasProjectStore.saveProject({
    id: "managed",
    projectId: "project",
    baseUrl: "https://saas.example",
    apiKey: "project-key",
  });
  const lease = await database.connectionRequestStore.createSaas({
    connectionRequestId: crypto.randomUUID(),
    connectionId: crypto.randomUUID(),
    connectionName: "cleanup",
    owner: "admin",
    service: "github",
    managedProjectId: "managed",
    providerConfigId: "config",
    externalUserId: "user",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  await database.connectionRequestStore.saveSaasRequest(lease, "remote");
  await database.connectionRequestStore.saveSaasCandidate(lease, {
    connectedAccountId: "account",
    status: "active",
    comment: null,
    profile: { accountId: "user", displayName: "User", grantedScopes: [] },
  });
  await database.connectionRequestStore.cancelSaas(lease.pending.connectionRequestId, "admin");
  database.close();
  const fetcher = vi.fn<typeof fetch>(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetcher);
  runtime = await createConnectorRuntime(options);
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  expect(fetcher.mock.calls[0][1]?.method).toBe("DELETE");
  await runtime.close();
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  database = new SqliteRuntimeDatabase(join(options.dataDir, "connect.sqlite"), { secretCodec: codec });
  try {
    expect((await database.saasProjectStore.getCleanupStats()).pending).toBe(1);
  } finally {
    database.close();
  }
});

async function fixture(services = ["github"]): Promise<ConnectorRuntimeOptions> {
  const root = await mkdtemp(join(tmpdir(), "open-connector-runtime-"));
  directories.push(root);
  const catalogDir = join(root, "catalog");
  await mkdir(catalogDir);
  for (const service of services)
    await cp(resolve(import.meta.dirname, `../../catalog/apps/${service}.json`), join(catalogDir, `${service}.json`));
  return {
    dataDir: join(root, "state"),
    publicOrigin,
    encryptionKey: "fixture-encryption-key",
    adminToken: "admin-token",
    runtimeToken: "runtime-token",
    assets: { catalogDir, migrationDirectory: resolve(import.meta.dirname, "../../migrations") },
  };
}

function request(
  path: string,
  body?: unknown,
  token = "admin-token",
  method = body ? "POST" : "GET",
): Promise<Response> {
  return runtime!.fetch(
    new Request(`${publicOrigin}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}
