import type {
  CredentialValidators,
  ExecutionContext,
  ProviderExecutors,
  ProviderProxyExecutor,
} from "../../core/types.ts";

import { optionalRecord, optionalString } from "../../core/cast.ts";
import { assertPublicHttpUrl, isPrivateNetworkAccessAllowed } from "../../core/request.ts";
import {
  createProviderFetch,
  defineProviderProxy,
  providerInputError,
  providerProxyEndpointPrefixes,
  providerResponseError,
  ProviderRequestError,
  readProviderJsonBody,
  requireApiKeyCredential,
  requiredInputString,
  runProviderRequest,
} from "../provider-runtime.ts";

const service = "fatedb";
const defaultBaseUrl = "https://fatedb.totto2727.dev";
const isApiEndpoint = providerProxyEndpointPrefixes("/api");
const accessSensitiveHeaders = ["cf-access-client-id", "cf-access-client-secret"] as const;

export const executors: ProviderExecutors = {};

export const proxy: ProviderProxyExecutor = defineProviderProxy({
  service,
  baseUrl: resolveBaseUrl,
  auth: {
    type: "credential_headers",
    headers: [
      { name: "cf-access-client-id", source: { type: "credential_value", name: "clientId" } },
      { name: "cf-access-client-secret", source: { type: "api_key" } },
    ],
  },
  allowedEndpoint: (endpoint) => isApiEndpoint(endpoint) || endpoint === "/mcp",
  sensitiveHeaders: accessSensitiveHeaders,
  allowPrivateNetwork: isPrivateNetworkAccessAllowed,
  redirect: "manual",
});

export const credentialValidators: CredentialValidators = {
  async apiKey(input, { fetcher, signal }) {
    const apiBaseUrl = normalizeInstanceUrl(input.values.baseUrl);
    const clientId = requiredInputString(input.values.clientId, "clientId");
    const guardedFetcher = createProviderFetch({
      fetch: fetcher,
      allowPrivateNetwork: isPrivateNetworkAccessAllowed,
      additionalSensitiveHeaders: accessSensitiveHeaders,
    });
    const payload = await runProviderRequest(
      { signal, label: "FateDB credential validation" },
      async (requestSignal) => {
        const response = await guardedFetcher(`${apiBaseUrl}/api/instance`, {
          headers: {
            "cf-access-client-id": clientId,
            "cf-access-client-secret": input.apiKey,
            accept: "application/json",
          },
          redirect: "manual",
          signal: requestSignal,
        });
        if (!response.ok) {
          throw new ProviderRequestError(response.status, "FateDB credential validation failed");
        }
        return readProviderJsonBody(response, {
          emptyBody: null,
          invalidJsonMessage: "FateDB credential validation returned invalid JSON",
          maxBytes: 1024 * 1024,
        });
      },
    );
    const instance = optionalRecord(payload);
    const instanceName = optionalString(instance?.name);
    if (!instanceName) {
      throw providerResponseError("FateDB credential validation returned an invalid instance payload");
    }
    return {
      profile: {
        accountId: `${apiBaseUrl}:${instanceName}`,
        displayName: instanceName,
      },
      metadata: { apiBaseUrl },
    };
  },
};

async function resolveBaseUrl(context: ExecutionContext): Promise<string> {
  const credential = await requireApiKeyCredential(context, service);
  const metadataUrl = optionalString(credential.metadata.apiBaseUrl);
  if (metadataUrl) {
    return normalizeInstanceUrl(metadataUrl);
  }
  return normalizeInstanceUrl(credential.values.baseUrl);
}

function normalizeInstanceUrl(value: unknown): string {
  const raw = optionalString(value) ?? defaultBaseUrl;
  const url = assertPublicHttpUrl(raw, {
    fieldName: "baseUrl",
    createError: providerInputError,
    allowPrivateNetwork: isPrivateNetworkAccessAllowed(),
  });
  if (url.username || url.password || url.search || url.hash) {
    throw providerInputError("baseUrl must not include credentials, a query, or a fragment");
  }
  url.pathname = url.pathname.replace(/\/+$/u, "").replace(/\/api$/u, "");
  return url.toString().replace(/\/$/u, "");
}
