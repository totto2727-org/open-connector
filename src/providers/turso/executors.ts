import type { CredentialValidators, ProviderExecutors, ProviderProxyExecutor } from "../../core/types.ts";
import type { TursoSqlContext } from "./sql-runtime.ts";

import {
  defineApiKeyProviderExecutors,
  defineProviderExecutors,
  defineProviderProxy,
  requireCustomCredential,
} from "../provider-runtime.ts";
import { tursoActionHandlers, tursoApiBaseUrl, validateTursoCredential } from "./runtime.ts";
import { createTursoSqlContext, executeTursoSql, tursoSqlHandlers } from "./sql-runtime.ts";

const service = "turso";

export const executors: ProviderExecutors = {
  ...defineApiKeyProviderExecutors(service, tursoActionHandlers),
  ...defineProviderExecutors({
    service,
    handlers: tursoSqlHandlers,
    async createContext(context, fetcher): Promise<TursoSqlContext> {
      const credential = await requireCustomCredential(context, service);
      return createTursoSqlContext(credential.values, fetcher, context.signal);
    },
  }),
};

export const proxy: ProviderProxyExecutor = defineProviderProxy({
  service,
  baseUrl: tursoApiBaseUrl,
  auth: { type: "api_key_authorization", prefix: "Bearer " },
  skipDnsValidation: true,
  customizeRequest({ headers }) {
    headers.set("accept", "application/json");
  },
});

export const credentialValidators: CredentialValidators = {
  async customCredential({ values }, { fetcher, signal }) {
    const context = createTursoSqlContext(values, fetcher, signal);
    await executeTursoSql({ sql: "SELECT 1 AS ok" }, context, "validate");
    return { profile: { accountId: context.url.hostname, displayName: context.url.hostname } };
  },
  apiKey(input, { fetcher, signal }) {
    return validateTursoCredential(input.apiKey, fetcher, signal);
  },
};
