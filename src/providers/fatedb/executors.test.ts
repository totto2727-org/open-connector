import type { ExecutionContext, ResolvedCredential } from "../../core/types.ts";

import { afterEach, describe, expect, it, vi } from "vitest";
import { setPrivateNetworkAccessAllowed } from "../../core/request.ts";
import { provider } from "./definition.ts";
import { credentialValidators, executors, proxy } from "./executors.ts";

const defaultOrigin = "https://fatedb.totto2727.dev";
const customOrigin = "https://fatedb.example.com";

function context(
  options: { baseUrl?: string; clientId?: string; metadata?: Record<string, unknown> } = {},
): ExecutionContext {
  const values: Record<string, string> = {
    apiKey: "saved-client-secret",
  };
  if (options.clientId !== undefined) {
    values.clientId = options.clientId;
  } else {
    values.clientId = "saved-client-id.access";
  }
  if (options.baseUrl !== undefined) {
    values.baseUrl = options.baseUrl;
  }
  const credential: ResolvedCredential = {
    authType: "api_key",
    apiKey: "saved-client-secret",
    values,
    profile: { accountId: `${defaultOrigin}:fatedb`, displayName: "fatedb", grantedScopes: [] },
    metadata: options.metadata ?? {},
  };
  return { getCredential: async () => credential };
}

afterEach(() => {
  vi.unstubAllGlobals();
  setPrivateNetworkAccessAllowed(false);
});

describe("FateDB provider", () => {
  it("requires Cloudflare Access service token credentials, allows optional instance URL, and is proxy-only", () => {
    expect(provider.authTypes).toEqual(["api_key"]);
    expect(provider.auth[0]).toMatchObject({
      type: "api_key",
      label: "CF-Access-Client-Secret",
      extraFields: [
        { key: "clientId", required: true, secret: false },
        { key: "baseUrl", required: false, secret: false },
      ],
    });
    expect(provider.actions).toEqual([]);
    expect(executors).toEqual({});
  });

  it.each([
    [undefined, defaultOrigin],
    ["", defaultOrigin],
    [customOrigin, customOrigin],
    [`${customOrigin}/`, customOrigin],
    [`${customOrigin}/api`, customOrigin],
    [`${customOrigin}/api/`, customOrigin],
  ])("validates %s through /api/instance with Cloudflare Access headers", async (baseUrl, expectedOrigin) => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({
        name: "fatedb",
        version: "0.12.0",
        hostname: new URL(expectedOrigin).hostname,
        clientId: "console",
        viewer: { kind: "service", clientId: "saved-client-id.access" },
      }),
    );
    const values: Record<string, string> = { clientId: "saved-client-id.access" };
    if (baseUrl !== undefined) {
      values.baseUrl = baseUrl;
    }
    await expect(credentialValidators.apiKey!({ apiKey: "saved-client-secret", values }, { fetcher })).resolves.toEqual(
      {
        profile: { accountId: `${expectedOrigin}:fatedb`, displayName: "fatedb" },
        metadata: { apiBaseUrl: expectedOrigin },
      },
    );
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(`${expectedOrigin}/api/instance`);
    const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(headers.get("cf-access-client-id")).toBe("saved-client-id.access");
    expect(headers.get("cf-access-client-secret")).toBe("saved-client-secret");
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe("manual");
  });

  it("rejects missing clientId before credential validation egress", async () => {
    const fetcher = vi.fn();
    await expect(
      credentialValidators.apiKey!({ apiKey: "saved-client-secret", values: {} }, { fetcher }),
    ).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("forwards /api and /mcp requests with stored Cloudflare Access headers and overrides caller headers", async () => {
    const fetcher = vi
      .fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json({ rows: [] }))
      .mockResolvedValueOnce(Response.json({ rows: [{ id: "e1" }] }))
      .mockResolvedValueOnce(Response.json({ jsonrpc: "2.0", id: 1, result: { tools: [] } }));
    vi.stubGlobal("fetch", fetcher);

    await expect(
      proxy(
        {
          endpoint: "/api/graphs/default/query",
          method: "POST",
          headers: {
            "cf-access-client-id": "attacker-id",
            "cf-access-client-secret": "attacker-secret",
          },
          body: { query: "schema:type(E, T)" },
        },
        context(),
      ),
    ).resolves.toMatchObject({ ok: true, response: { status: 200, data: { rows: [{ id: "e1" }] } } });

    await expect(
      proxy(
        {
          endpoint: "/mcp",
          method: "POST",
          body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
        },
        context(),
      ),
    ).resolves.toMatchObject({ ok: true, response: { status: 200, data: { jsonrpc: "2.0", id: 1 } } });

    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      `${defaultOrigin}/api/graphs/default/query`,
      `${defaultOrigin}/mcp`,
    ]);
    for (const [, init] of fetcher.mock.calls) {
      expect(init?.redirect).toBe("manual");
      const headers = new Headers(init?.headers);
      expect(headers.get("cf-access-client-id")).toBe("saved-client-id.access");
      expect(headers.get("cf-access-client-secret")).toBe("saved-client-secret");
    }
  });

  it("uses validated connection metadata when proxying requests", async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ graphs: ["default"] }),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(
      proxy(
        { endpoint: "/api/graphs", method: "GET" },
        context({ baseUrl: "https://unused.example.com", metadata: { apiBaseUrl: customOrigin } }),
      ),
    ).resolves.toMatchObject({ ok: true, response: { status: 200, data: { graphs: ["default"] } } });
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(`${customOrigin}/api/graphs`);
  });

  it.each([
    "/",
    "/assets/app.js",
    "/mcp/extra",
    "/api-other",
    "/api/../assets/app.js",
    "https://attacker.example.com/api/graphs",
    "//attacker.example.com/api/graphs",
  ])("rejects unsupported endpoint %s before egress", async (endpoint) => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(proxy({ endpoint, method: "GET" }, context())).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    "file:///etc/passwd",
    "http://127.0.0.1",
    "http://169.254.169.254",
    "https://user:password@fatedb.example.com",
    `${customOrigin}?token=secret`,
    `${customOrigin}#fragment`,
  ])("rejects unsafe instance URL %s before credential validation", async (baseUrl) => {
    const fetcher = vi.fn();
    await expect(
      credentialValidators.apiKey!(
        { apiKey: "saved-client-secret", values: { clientId: "saved-client-id.access", baseUrl } },
        { fetcher },
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("allows private instances only with the deployment opt-in", async () => {
    const fetcher = vi.fn(async () => Response.json({ name: "fatedb" }));
    const input = {
      apiKey: "saved-client-secret",
      values: { clientId: "saved-client-id.access", baseUrl: "http://10.0.0.5" },
    };
    setPrivateNetworkAccessAllowed(false);
    await expect(credentialValidators.apiKey!(input, { fetcher })).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
    setPrivateNetworkAccessAllowed(true);
    await expect(credentialValidators.apiKey!(input, { fetcher })).resolves.toMatchObject({
      metadata: { apiBaseUrl: "http://10.0.0.5" },
    });
  });

  it.each([401, 403, 302, 500])(
    "rejects credential HTTP %s without exposing secret-bearing error bodies",
    async (status) => {
      const fetcher = vi.fn(
        async () =>
          new Response("invalid saved-client-secret", {
            status,
            headers: { location: "https://team.cloudflareaccess.com/cdn-cgi/access/login" },
          }),
      );
      await expect(
        credentialValidators.apiKey!(
          { apiKey: "saved-client-secret", values: { clientId: "saved-client-id.access", baseUrl: customOrigin } },
          { fetcher },
        ),
      ).rejects.toMatchObject({
        status,
        message: "FateDB credential validation failed",
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    Response.json({ hostname: "fatedb.example.com" }),
    Response.json(null),
    new Response("<html>Cloudflare Access</html>"),
    new Response("x".repeat(1024 * 1024 + 1)),
  ])("rejects malformed, nameless, or oversized validation responses", async (response) => {
    const fetcher = vi.fn(async () => response.clone());
    await expect(
      credentialValidators.apiKey!(
        { apiKey: "saved-client-secret", values: { clientId: "saved-client-id.access", baseUrl: customOrigin } },
        { fetcher },
      ),
    ).rejects.toBeInstanceOf(Error);
  });

  it("requires a configured credential before proxy egress", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(
      proxy({ endpoint: "/api/graphs", method: "GET" }, { getCredential: async () => undefined }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "authorization_failed" },
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
