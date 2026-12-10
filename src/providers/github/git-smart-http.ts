import type { ExecutionContext } from "../../core/types.ts";

import { basicAuthorizationHeader, createProviderFetch, requireBearerCredential } from "../provider-runtime.ts";

interface GitHubGitRequest {
  target: Pick<ExecutionContext, "getCredential">;
  path: string;
  requestContentType?: string;
  responseContentType: string;
}

const gitFetch = createProviderFetch({ skipDnsValidation: true });

/** Send only Git protocol headers and stream packet lines and packs as bytes. */
export async function forwardGitHubGit(request: Request, options: GitHubGitRequest): Promise<Response> {
  const { accessToken } = await requireBearerCredential(options.target, "github");
  const headers = new Headers({
    authorization: basicAuthorizationHeader(`x-access-token:${accessToken}`),
    accept: options.responseContentType,
    "accept-encoding": "identity",
  });
  const protocol = request.headers.get("git-protocol");
  if (protocol) headers.set("git-protocol", protocol);
  if (options.requestContentType) {
    headers.set("content-type", options.requestContentType);
    if (request.headers.get("content-encoding") === "gzip") headers.set("content-encoding", "gzip");
  }
  const init: RequestInit & { duplex: "half" } = {
    method: request.method,
    headers,
    body: options.requestContentType ? request.body : undefined,
    duplex: "half",
    redirect: "manual",
    signal: request.signal,
  };
  return await gitFetch(`https://github.com${options.path}`, init);
}
