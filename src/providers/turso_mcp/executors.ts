import type { CredentialValidators, ProviderExecutors } from "../../core/types.ts";
import type { OAuthProviderContext, ProviderRuntimeHandler } from "../provider-runtime.ts";
import type { Client } from "@modelcontextprotocol/client";

import { SdkHttpError, UnauthorizedError } from "@modelcontextprotocol/client";
import { withMcpClient } from "../mcp-client.ts";
import {
  defineOAuthProviderExecutors,
  mapProviderActionHandlers,
  ProviderRequestError,
  providerResponseError,
  providerUserAgent,
  runProviderRequest,
} from "../provider-runtime.ts";
import { tursoMcpEndpoint, tursoMcpService, tursoMcpTools } from "./actions.ts";

type TursoMcpContext = Pick<OAuthProviderContext, "accessToken" | "fetcher" | "signal">;

const toolHandlers = mapProviderActionHandlers(
  tursoMcpService,
  tursoMcpTools,
  (tool): ProviderRuntimeHandler<OAuthProviderContext> =>
    (input, context) =>
      requestTursoMcp(context, "execute", async (client, signal) => {
        const result = await client.callTool({ name: tool.name, arguments: input }, { signal });
        if ("isError" in result && result.isError) {
          throw new ProviderRequestError(400, `Turso MCP rejected ${tool.name}`, result.content);
        }
        return { result };
      }),
);

export const executors: ProviderExecutors = defineOAuthProviderExecutors(tursoMcpService, {
  ...toolHandlers,
  async list_tools(_input, context) {
    return { tools: await listTursoTools(context, "execute") };
  },
});

export const credentialValidators: CredentialValidators = {
  async oauth2({ accessToken }, { fetcher, signal }) {
    const tools = await listTursoTools({ accessToken, fetcher, signal }, "validate");
    const supportedNames = new Set(tursoMcpTools.map(({ name }) => name));
    if (!tools.some(({ name }) => supportedNames.has(name))) {
      throw new ProviderRequestError(400, "Turso MCP did not expose any supported tools for this grant");
    }
  },
};

function listTursoTools(
  context: TursoMcpContext,
  phase: "execute" | "validate",
): Promise<Awaited<ReturnType<Client["listTools"]>>["tools"]> {
  return requestTursoMcp(context, phase, async (client, signal) => {
    const response = await client.listTools({}, { signal });
    const tools = [...response.tools];
    const cursors = new Set<string>();
    let cursor = response.nextCursor;
    while (cursor !== undefined) {
      if (cursors.has(cursor)) throw providerResponseError("Turso MCP returned a repeated tool listing cursor");
      cursors.add(cursor);
      const page = await client.listTools({ cursor }, { signal });
      tools.push(...page.tools);
      cursor = page.nextCursor;
    }
    return tools;
  });
}

function requestTursoMcp<T>(
  context: TursoMcpContext,
  phase: "execute" | "validate",
  run: (client: Client, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  return runProviderRequest({ signal: context.signal, label: "Turso MCP" }, (signal) =>
    withMcpClient(
      {
        endpoint: new URL(tursoMcpEndpoint),
        transport: "streamable_http",
        fetcher: context.fetcher,
        headers: { authorization: `Bearer ${context.accessToken}`, "user-agent": providerUserAgent },
        redirect: "manual",
        signal,
        terminateSession: true,
        mapError(error) {
          if (error instanceof UnauthorizedError) {
            return new ProviderRequestError(
              phase === "validate" ? 400 : 401,
              "Turso MCP rejected the OAuth credential",
            );
          }
          if (error instanceof SdkHttpError && error.status >= 400) {
            const status = phase === "validate" && (error.status === 401 || error.status === 403) ? 400 : error.status;
            return new ProviderRequestError(status, `Turso MCP request returned HTTP ${error.status}`);
          }
          return error;
        },
      },
      (client) => run(client, signal),
    ),
  );
}
