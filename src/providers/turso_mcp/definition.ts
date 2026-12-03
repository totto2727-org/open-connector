import type { ProviderDefinition } from "../../core/types.ts";

import { tursoMcpActions, tursoMcpEndpoint, tursoMcpService } from "./actions.ts";

export const provider: ProviderDefinition = {
  service: tursoMcpService,
  displayName: "Turso Cloud MCP",
  description: "Manage Turso Cloud databases and run scoped SQL operations using the hosted Turso MCP server.",
  categories: ["Data", "Developer Tools"],
  authTypes: ["oauth2"],
  auth: [
    {
      type: "oauth2",
      authorizationUrl: "https://app.turso.tech/oauth/mcp/authorize",
      tokenUrl: "https://api.turso.tech/v1/oauth/token",
      tokenEndpointAuthMethod: "none",
      scopes: [],
      pkce: { method: "S256" },
      authorizationParams: { resource: tursoMcpEndpoint },
      clientSetup: {
        docsUrl: "https://docs.turso.tech/integrations/mcp",
        steps: [
          "Copy the Callback URL shown below.",
          'POST {"client_name":"OpenConnector","redirect_uris":["<Callback URL>"],"grant_types":["authorization_code"],"response_types":["code"],"token_endpoint_auth_method":"none"} as JSON to https://api.turso.tech/v1/oauth/register.',
          "Enter the returned client_id and leave Client Secret empty. Choose the organization, group and permissions on the Turso consent screen.",
        ],
      },
    },
  ],
  homepageUrl: "https://docs.turso.tech/integrations/mcp",
  actions: tursoMcpActions,
};
