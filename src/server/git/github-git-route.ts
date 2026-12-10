import type { ConnectionService } from "../../connection-service.ts";
import type { ActionPolicySnapshot } from "../../core/action-policy.ts";
import type { ProviderHttpDispatchOptions } from "../../core/provider-http-dispatch.ts";
import type { GitHubGitGrant } from "./github-git-config.ts";
import type { Context } from "hono";

import { ConnectionError } from "../../connection-service.ts";
import { optionalInteger, optionalRecord } from "../../core/cast.ts";
import { ProviderDispatchRequestError, withProviderHttpDispatchResult } from "../../providers/provider-runtime.ts";
import { readRuntimeGrant } from "../api/auth.ts";
import { jsonError } from "../api/http-utils.ts";
import { writeRuntimeGitResponse } from "../api/runtime-api.ts";
import { githubRepositoryPattern } from "./github-git-config.ts";

interface GitHubGitRouteOptions {
  grants: readonly GitHubGitGrant[];
  connections: ConnectionService;
  getPolicy(context: Context): Promise<ActionPolicySnapshot>;
  providerHttpDispatch?: ProviderHttpDispatchOptions;
}

const pathPattern = new RegExp(
  `^/v1/git/github/(${githubRepositoryPattern.source})\\.git/(info/refs|git-upload-pack|git-receive-pack)$`,
);

export async function serveGitHubGit(context: Context, options: GitHubGitRouteOptions): Promise<Response> {
  const token = readRuntimeGrant(context);
  if (!token) return jsonError(context, 401, "unauthorized", "A valid stored runtime bearer token is required.");

  const request = context.req.raw;
  const url = new URL(request.url);
  const match = pathPattern.exec(url.pathname);
  if (!match) return jsonError(context, 404, "not_found", "Git endpoint not found.");
  const [, repository, endpoint] = match;
  const discovery = endpoint === "info/refs";
  if (request.method !== (discovery ? "GET" : "POST")) {
    return jsonError(context, 405, "invalid_method", "Invalid method for this Git endpoint.");
  }
  const service = discovery ? url.searchParams.get("service") : endpoint;
  if (
    (service !== "git-upload-pack" && service !== "git-receive-pack") ||
    url.search !== (discovery ? `?service=${service}` : "")
  ) {
    return jsonError(context, 400, "invalid_input", "Invalid Git service query.");
  }

  const grant = options.grants.find((entry) => entry.tokenId === token.tokenId && entry.repository === repository);
  if (!grant || (service === "git-receive-pack" && grant.access !== "write")) {
    return jsonError(context, 403, "git_not_allowed", "This Git repository or operation is not granted.");
  }
  const policy = await options.getPolicy(context);
  const proxy = policy.evaluateProxy("github", "github-git");
  const connection = policy.evaluateConnection(grant.connectionId);
  for (const decision of [proxy, connection]) {
    if (!decision.allowed) return jsonError(context, 403, decision.code, decision.message);
  }

  const contentType = `application/x-${service}-request`;
  const encoding = request.headers.get("content-encoding");
  if (
    !discovery &&
    (!request.body ||
      request.headers.get("content-type") !== contentType ||
      (encoding && encoding !== "identity" && encoding !== "gzip"))
  ) {
    return jsonError(context, 415, "unsupported_media_type", "Invalid Git request body or media type.");
  }

  try {
    return await withProviderHttpDispatchResult(
      { operation: "proxy", service: "github", connectionId: grant.connectionId },
      async () => {
        const target = await options.connections.resolveForExecution("github", undefined, grant.connectionId);
        if (target.kind !== "local" || target.summary?.id !== grant.connectionId) {
          return jsonError(context, 503, "git_connection_unavailable", "The GitHub connection cannot serve Git HTTPS.");
        }
        const { forwardGitHubGit } = await import("../../providers/github/git-smart-http.ts");
        const responseContentType = `application/x-${service}-${discovery ? "advertisement" : "result"}`;
        const upstream = await forwardGitHubGit(request, {
          target,
          path: `/${grant.repository}.git/${endpoint}${url.search}`,
          requestContentType: discovery ? undefined : contentType,
          responseContentType,
        });
        return await writeRuntimeGitResponse(upstream, responseContentType);
      },
      options.providerHttpDispatch,
    );
  } catch (error) {
    if (error instanceof ConnectionError) {
      return jsonError(context, 503, "git_connection_unavailable", "The GitHub connection cannot serve Git HTTPS.");
    }
    if (error instanceof ProviderDispatchRequestError) {
      const retryAfter = optionalInteger(optionalRecord(error.details)?.retryAfterSeconds);
      if (retryAfter !== undefined) context.header("Retry-After", String(retryAfter));
      return jsonError(context, 429, "rate_limited", "GitHub request rate limit reached.");
    }
    return jsonError(context, 502, "git_upstream_error", "GitHub Smart HTTP request failed.");
  }
}
