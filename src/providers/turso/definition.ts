import type { ProviderDefinition } from "../../core/types.ts";

import { tursoActions } from "./actions.ts";
import { tursoSqlActions } from "./sql-actions.ts";

const service = "turso";

export const provider: ProviderDefinition = {
  service,
  displayName: "Turso",
  categories: ["Developer Tools", "Data"],
  authTypes: ["api_key", "custom_credential"],
  auth: [
    {
      type: "api_key",
      label: "Platform API Token",
      placeholder: "eyJ...",
      description:
        "Turso Platform API token used with the Authorization Bearer header. Create one with `turso auth api-tokens mint <name>` as documented here: https://docs.turso.tech/cli/auth/api-tokens/mint.",
      extraFields: [],
    },
    {
      type: "custom_credential",
      fields: [
        {
          key: "hostname",
          label: "Database hostname",
          inputType: "text",
          required: true,
          secret: false,
          placeholder: "your-database-your-org.turso.io",
          description: "The hostname shown by turso db show <database> --http-url, without the scheme or path.",
        },
        {
          key: "databaseToken",
          label: "Database token",
          inputType: "password",
          required: true,
          secret: true,
          description:
            "A token minted for this database with turso db tokens create. Use a read-only token to restrict this connection to reads.",
        },
      ],
      testAction: {
        actionName: "execute_sql",
        input: { sql: "SELECT 1 AS ok" },
      },
    },
  ],
  homepageUrl: "https://turso.tech",
  actions: [...tursoActions, ...tursoSqlActions],
};
