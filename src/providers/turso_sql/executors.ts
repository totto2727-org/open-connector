import type { CredentialValidators, ProviderExecutors } from "../../core/types.ts";
import type { ProviderActionHandlers } from "../provider-runtime.ts";
import type { TursoSqlContext } from "./runtime.ts";

import { defineProviderExecutors, requireCustomCredential } from "../provider-runtime.ts";
import { createTursoSqlContext, executeTursoSql } from "./runtime.ts";

const service = "turso_sql";
const handlers: ProviderActionHandlers<typeof service, typeof executeTursoSql> = {
  execute_sql: executeTursoSql,
};

export const executors: ProviderExecutors = defineProviderExecutors({
  service,
  handlers,
  async createContext(context, fetcher): Promise<TursoSqlContext> {
    const credential = await requireCustomCredential(context, service);
    return createTursoSqlContext(credential.values, fetcher, context.signal);
  },
});

export const credentialValidators: CredentialValidators = {
  async customCredential({ values }, { fetcher, signal }) {
    const context = createTursoSqlContext(values, fetcher, signal);
    await executeTursoSql({ sql: "SELECT 1 AS ok" }, context, "validate");
    return { profile: { accountId: context.url.hostname, displayName: context.url.hostname } };
  },
};
