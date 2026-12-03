import type { ProviderDefinition } from "../../core/types.ts";

import { tursoSqlActions } from "./actions.ts";

export const provider: ProviderDefinition = {
  service: "turso_sql",
  displayName: "Turso SQL",
  categories: ["Data", "Developer Tools"],
  authTypes: ["custom_credential"],
  auth: [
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
  actions: tursoSqlActions,
};
