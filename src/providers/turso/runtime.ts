import type { CredentialValidationResult } from "../../core/types.ts";
import type { ProviderActionHandlerSubset } from "../provider-runtime.ts";
import type { ApiKeyProviderContext } from "../provider-runtime.ts";

import { compactObject, optionalBoolean, optionalNumber, optionalRecord, optionalString } from "../../core/cast.ts";
import { encodePathSegment } from "../../core/request.ts";
import {
  createProviderTimeout,
  isAbortLikeError,
  ProviderRequestError,
  providerInputError,
  providerResponseError,
  providerUserAgent,
  requiredInputString,
  requiredResponseRecord,
  setSearchParams,
} from "../provider-runtime.ts";

export const tursoApiBaseUrl: string = "https://api.turso.tech";

type TursoPhase = "validate" | "execute";
type TursoMethod = "GET" | "POST" | "DELETE" | "PATCH";
type TursoActionHandler = (input: Record<string, unknown>, context: ApiKeyProviderContext) => Promise<unknown>;

interface TursoRequestInput {
  path: string;
  method: TursoMethod;
  phase: TursoPhase;
  body?: Record<string, unknown>;
  query?: Record<string, string | undefined>;
}

export const tursoActionHandlers: ProviderActionHandlerSubset<"turso", TursoActionHandler> = {
  async list_organizations(_input, context) {
    const payload = await requestTursoJson({ path: "/v1/organizations", method: "GET", phase: "execute" }, context);
    return { organizations: extractResourceList(payload, ["organizations"]) };
  },
  async get_organization(input, context) {
    const organizationSlug = requiredInputString(input.organizationSlug, "organizationSlug");
    const payload = await requestTursoJson(
      { path: `/v1/organizations/${encodeURIComponent(organizationSlug)}`, method: "GET", phase: "execute" },
      context,
    );
    return { organization: extractSingleResource(payload, ["organization"]) };
  },
  async list_locations(_input, context) {
    const payload = await requestTursoJson({ path: "/v1/locations", method: "GET", phase: "execute" }, context);
    return { locations: extractResourceList(payload, ["locations", "regions"]) };
  },
  async list_groups(input, context) {
    const organizationSlug = requiredInputString(input.organizationSlug, "organizationSlug");
    const payload = await requestTursoJson(
      {
        path: `/v1/organizations/${encodeURIComponent(organizationSlug)}/groups`,
        method: "GET",
        phase: "execute",
      },
      context,
    );
    return { groups: extractResourceList(payload, ["groups"]) };
  },
  async get_group(input, context) {
    const organizationSlug = requiredInputString(input.organizationSlug, "organizationSlug");
    const groupName = requiredInputString(input.name, "name");
    const payload = await requestTursoJson(
      {
        path: `/v1/organizations/${encodeURIComponent(organizationSlug)}/groups/${encodeURIComponent(groupName)}`,
        method: "GET",
        phase: "execute",
      },
      context,
    );
    return { group: extractSingleResource(payload, ["group"]) };
  },
  async create_group(input, context) {
    const organizationSlug = requiredInputString(input.organizationSlug, "organizationSlug");
    const payload = await requestTursoJson(
      {
        path: `/v1/organizations/${encodeURIComponent(organizationSlug)}/groups`,
        method: "POST",
        phase: "execute",
        body: compactObject({
          name: requiredInputString(input.name, "name"),
          location: requiredInputString(input.location, "location"),
          extensions: normalizeExtensions(input.extensions),
        }),
      },
      context,
    );
    return { group: extractSingleResource(payload, ["group"]) };
  },
  async list_databases(input, context) {
    const payload = await requestTursoJson(
      {
        path: databaseCollectionPath(input),
        method: "GET",
        phase: "execute",
        query: { group: optionalString(input.group) },
      },
      context,
    );
    return { databases: extractResourceList(payload, ["databases"]) };
  },
  async get_database(input, context) {
    const payload = await requestTursoJson({ path: databasePath(input), method: "GET", phase: "execute" }, context);
    return { database: extractSingleResource(payload, ["database"]) };
  },
  async create_database(input, context) {
    const payload = await requestTursoJson(
      {
        path: databaseCollectionPath(input),
        method: "POST",
        phase: "execute",
        body: {
          name: requiredInputString(input.name, "name"),
          group: requiredInputString(input.group, "group"),
          use_tursodb: optionalBoolean(input.useTursoDb),
        },
      },
      context,
    );
    return { database: extractSingleResource(payload, ["database"]) };
  },
  async delete_database(input, context) {
    await requestTursoJson({ path: databasePath(input), method: "DELETE", phase: "execute" }, context);
    return { deleted: true };
  },
  async create_branch(input, context) {
    const payload = await requestTursoJson(
      {
        path: databaseCollectionPath(input),
        method: "POST",
        phase: "execute",
        body: {
          name: requiredInputString(input.name, "name"),
          group: requiredInputString(input.group, "group"),
          seed: {
            type: "database",
            name: requiredInputString(input.source, "source"),
            timestamp: optionalString(input.timestamp),
          },
        },
      },
      context,
    );
    return { database: extractSingleResource(payload, ["database"]) };
  },
  async list_branches(input, context) {
    const payload = await requestTursoJson(
      {
        path: databaseCollectionPath(input),
        method: "GET",
        phase: "execute",
        query: { parent: requiredInputString(input.parentId, "parentId") },
      },
      context,
    );
    return { databases: extractResourceList(payload, ["databases"]) };
  },
  async get_database_config(input, context) {
    const payload = await requestTursoJson(
      {
        path: `${databasePath(input)}/configuration`,
        method: "GET",
        phase: "execute",
      },
      context,
    );
    return { configuration: requiredResponseRecord(payload, "Turso database configuration") };
  },
  async set_database_config(input, context) {
    const config = optionalRecord(input.configuration);
    const body = compactObject({
      size_limit: config?.sizeLimit,
      delete_protection: config?.deleteProtection,
      block_reads: config?.blockReads,
      block_writes: config?.blockWrites,
      allowed_ips: config?.allowedIps,
      allowed_aws_vpc_ids: config?.allowedAwsVpcIds,
    });
    if (!Object.keys(body).length) throw providerInputError("Specify at least one database setting to update");
    const payload = await requestTursoJson(
      {
        path: `${databasePath(input)}/configuration`,
        method: "PATCH",
        phase: "execute",
        body,
      },
      context,
    );
    return { configuration: requiredResponseRecord(payload, "Turso database configuration") };
  },
  async database_analytics(input, context) {
    const payload = await requestTursoJson(
      {
        path: `${databasePath(input)}/stats`,
        method: "GET",
        phase: "execute",
      },
      context,
    );
    const result = requiredResponseRecord(payload, "Turso database statistics");
    if (result.top_queries === null) return { topQueries: [] };
    if (!Array.isArray(result.top_queries))
      throw providerResponseError("Turso database statistics are missing top queries");
    return { topQueries: result.top_queries };
  },
  async list_deleted_databases(input, context) {
    const payload = await requestTursoJson(
      {
        path: `${recoveryPath(input)}/databases`,
        method: "GET",
        phase: "execute",
        query: { ...recoveryPagination(input), deleted: "true", search: optionalString(input.search) },
      },
      context,
    );
    return compactObject({
      databases: extractResourceList(payload, ["databases"]),
      nextCursor: nextRecoveryCursor(payload),
    });
  },
  async restore_database(input, context) {
    const databaseId = tursoPathSegment(input.databaseId, "databaseId");
    const name = optionalString(input.name);
    const payload = await requestTursoJson(
      {
        path: `${recoveryPath(input)}/databases/${databaseId}/restore`,
        method: "POST",
        phase: "execute",
        body: name === undefined ? undefined : { name },
      },
      context,
    );
    return { database: extractSingleResource(payload, ["database"]) };
  },
  async list_deleted_groups(input, context) {
    const payload = await requestTursoJson(
      {
        path: `${recoveryPath(input)}/deleted-groups`,
        method: "GET",
        phase: "execute",
        query: recoveryPagination(input),
      },
      context,
    );
    return compactObject({
      groups: extractResourceList(payload, ["groups"]),
      nextCursor: nextRecoveryCursor(payload),
    });
  },
  async restore_group(input, context) {
    const groupId = tursoPathSegment(input.groupId, "groupId");
    const payload = await requestTursoJson(
      {
        path: `${recoveryPath(input)}/groups/${groupId}/restore`,
        method: "POST",
        phase: "execute",
      },
      context,
    );
    const result = requiredResponseRecord(payload, "Turso group restore result");
    return {
      group: extractSingleResource(result, ["group"]),
      databases: extractResourceList(result.databases ?? [], ["databases"]),
      failures: optionalRecord(result.failures) ?? {},
    };
  },
  async set_organization_restore_enabled(input, context) {
    const organizationSlug = tursoPathSegment(input.organizationSlug, "organizationSlug");
    const enabled = optionalBoolean(input.enabled);
    if (enabled === undefined) throw providerInputError("enabled must be a boolean");
    const payload = await requestTursoJson(
      {
        path: `/v1/organizations/${organizationSlug}`,
        method: "PATCH",
        phase: "execute",
        body: { restore_enabled: enabled },
      },
      context,
    );
    return { organization: extractSingleResource(payload, ["organization"]) };
  },
};

function tursoPathSegment(value: unknown, fieldName: string): string {
  const segment = requiredInputString(value, fieldName);
  if (segment === "." || segment === ".." || ["/", "\\", "%"].some((separator) => segment.includes(separator))) {
    throw providerInputError(`${fieldName} must be a single URL path segment`);
  }
  return encodePathSegment(segment);
}

function databaseCollectionPath(input: Record<string, unknown>): string {
  return `/v1/organizations/${tursoPathSegment(input.organizationSlug, "organizationSlug")}/databases`;
}

function databasePath(input: Record<string, unknown>): string {
  return `${databaseCollectionPath(input)}/${tursoPathSegment(input.name, "name")}`;
}

function recoveryPath(input: Record<string, unknown>): string {
  return `/v3/organizations/${tursoPathSegment(input.organizationId, "organizationId")}`;
}

function recoveryPagination(input: Record<string, unknown>): Record<string, string | undefined> {
  const limit = optionalNumber(input.limit);
  return { limit: limit === undefined ? undefined : String(limit), cursor: optionalString(input.cursor) };
}

function nextRecoveryCursor(payload: unknown): string | undefined {
  return optionalString(optionalRecord(optionalRecord(payload)?.pagination)?.next);
}

export async function validateTursoCredential(
  apiKey: string,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<CredentialValidationResult> {
  const payload = await requestTursoJson(
    { path: "/v1/auth/validate", method: "GET", phase: "validate" },
    { apiKey, fetcher, signal },
  );
  return {
    profile: {
      accountId: "turso-api-token",
      displayName: "Turso API Token",
    },
    grantedScopes: [],
    metadata: compactObject({
      apiBaseUrl: tursoApiBaseUrl,
      validationEndpoint: "/v1/auth/validate",
      expiresAt: normalizeExpiration(extractExpiration(payload)),
    }),
  };
}

async function requestTursoJson(
  input: TursoRequestInput,
  context: Pick<ApiKeyProviderContext, "apiKey" | "fetcher" | "signal">,
): Promise<unknown> {
  const timeout = createProviderTimeout(context.signal);
  try {
    const url = new URL(input.path, tursoApiBaseUrl);
    if (input.query) setSearchParams(url, input.query);
    const response = await context.fetcher(url, {
      method: input.method,
      headers: compactObject({
        authorization: `Bearer ${context.apiKey}`,
        accept: "application/json",
        "content-type": input.body ? "application/json" : undefined,
        "user-agent": providerUserAgent,
      }) as Record<string, string>,
      body: input.body ? JSON.stringify(input.body) : undefined,
      signal: timeout.signal,
    });
    const payload = await readTursoPayload(response);
    if (!response.ok) {
      throw createTursoError(response.status, payload, input.phase);
    }
    return payload;
  } catch (error) {
    if (error instanceof ProviderRequestError) throw error;
    throw new ProviderRequestError(
      timeout.didTimeout() || isAbortLikeError(error) ? 504 : 502,
      error instanceof Error ? `Turso request failed: ${error.message}` : "Turso request failed",
    );
  } finally {
    timeout.cleanup();
  }
}

async function readTursoPayload(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { message: text };
  }
}

function createTursoError(status: number, payload: unknown, phase: TursoPhase): ProviderRequestError {
  const message = extractErrorMessage(payload) ?? `Turso request failed with ${status}`;
  if (status === 429) return new ProviderRequestError(429, message, payload);
  if (status === 401 || status === 403) {
    return new ProviderRequestError(phase === "validate" ? 400 : status, message, payload);
  }
  if ([400, 404, 409, 422].includes(status)) {
    return new ProviderRequestError(400, message, payload);
  }
  return new ProviderRequestError(status || 502, message, payload);
}

function normalizeExtensions(value: unknown): string | string[] | undefined {
  if (value === undefined) return undefined;
  if (value === "all") return "all";
  if (!Array.isArray(value)) {
    throw new ProviderRequestError(400, "extensions must be 'all' or an array");
  }
  return value.map((item) => requiredInputString(item, "extensions"));
}

function extractResourceList(payload: unknown, keys: string[]): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.flatMap((item) => {
      const record = optionalRecord(item);
      return record ? [normalizeResource(record)] : [];
    });
  }
  const record = optionalRecord(payload);
  if (!record) {
    throw new ProviderRequestError(502, "Turso returned an invalid list response");
  }
  for (const key of [...keys, "data"]) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value.flatMap((item) => {
        const child = optionalRecord(item);
        return child ? [normalizeResource(child)] : [];
      });
    }
  }
  throw new ProviderRequestError(502, "Turso list response is missing items");
}

function extractSingleResource(payload: unknown, keys: string[]): Record<string, unknown> {
  const record = optionalRecord(payload);
  if (!record) {
    throw new ProviderRequestError(502, "Turso returned an invalid resource response");
  }
  for (const key of [...keys, "data"]) {
    const value = optionalRecord(record[key]);
    if (value) return normalizeResource(value);
  }
  return normalizeResource(record);
}

function normalizeResource(raw: Record<string, unknown>): Record<string, unknown> {
  return compactObject({
    slug: optionalString(raw.slug),
    name: optionalString(raw.name),
    type: optionalString(raw.type),
    location: optionalString(raw.location),
    uuid: optionalString(raw.uuid),
    group: optionalString(raw.group),
    hostname: optionalString(raw.hostname),
    code: optionalString(raw.code),
    raw,
  });
}

function extractExpiration(payload: unknown): number | undefined {
  const record = optionalRecord(payload);
  return (
    optionalNumber(record?.exp) ??
    optionalNumber(optionalRecord(record?.auth)?.exp) ??
    optionalNumber(optionalRecord(record?.token)?.exp)
  );
}

function normalizeExpiration(value: number | undefined): string | undefined {
  return value == null || value < 0 ? undefined : new Date(value * 1_000).toISOString();
}

function extractErrorMessage(payload: unknown): string | undefined {
  if (typeof payload === "string" && payload.trim()) return payload;
  const record = optionalRecord(payload);
  if (!record) return undefined;
  const nestedError = optionalRecord(record.error);
  return (
    optionalString(record.message) ??
    optionalString(record.error) ??
    optionalString(record.detail) ??
    optionalString(record.title) ??
    optionalString(nestedError?.message) ??
    optionalString(nestedError?.detail)
  );
}
