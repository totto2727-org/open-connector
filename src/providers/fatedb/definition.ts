import type { ProviderDefinition } from "../../core/types.ts";

export const provider: ProviderDefinition = {
  service: "fatedb",
  displayName: "FateDB",
  description:
    "Query and inspect a FateDB semantic graph database instance through its Cloudflare Access-protected HTTP API and MCP endpoint.",
  categories: ["Database", "Developer Tools"],
  authTypes: ["api_key"],
  auth: [
    {
      type: "api_key",
      label: "CF-Access-Client-Secret",
      placeholder: "Enter your Cloudflare Access service token client secret",
      description:
        "Cloudflare Access service token Client Secret sent as the CF-Access-Client-Secret header on requests to FateDB.",
      extraFields: [
        {
          key: "clientId",
          label: "CF-Access-Client-Id",
          inputType: "text",
          required: true,
          secret: false,
          placeholder: "<token-id>.access",
          description:
            "Cloudflare Access service token Client ID sent as the CF-Access-Client-Id header on requests to FateDB.",
        },
        {
          key: "baseUrl",
          label: "FateDB Instance URL",
          inputType: "text",
          required: false,
          secret: false,
          placeholder: "https://fatedb.totto2727.dev",
          description:
            "Optional HTTP or HTTPS URL of the FateDB instance. Defaults to https://fatedb.totto2727.dev. A trailing /api is optional. Private-network instances require OOMOL_CONNECT_ALLOW_PRIVATE_NETWORK in the self-hosted runtime. Unsafe local, reserved, and cloud-metadata targets remain blocked.",
        },
      ],
    },
  ],
  homepageUrl: "https://github.com/totto2727-org/fatedb",
  actions: [],
};
