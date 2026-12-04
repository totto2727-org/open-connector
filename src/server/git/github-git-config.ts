import { optionalRecord } from "../../core/cast.ts";

export interface GitHubGitGrant {
  tokenId: string;
  connectionId: string;
  repository: string;
  access: "read" | "write";
}

// Keep configuration and request matching on the same repository name grammar.
export const githubRepositoryPattern: RegExp = /[a-z0-9-]+\/[a-z0-9_.-]+/i;

export function parseGitHubGitGrants(value: string | undefined): GitHubGitGrant[] {
  const invalid = () => new Error("OOMOL_CONNECT_GITHUB_GIT_GRANTS must be a JSON array of unique GitHub Git grants.");
  if (!value?.trim()) return [];
  let entries: unknown;
  try {
    entries = JSON.parse(value);
  } catch {
    throw invalid();
  }
  if (!Array.isArray(entries)) throw invalid();

  const seen = new Set<string>();
  return entries.map((entry: unknown) => {
    const { tokenId, connectionId, repository, access } = optionalRecord(entry) ?? {};
    if (
      typeof tokenId !== "string" ||
      !/^[\w-]+$/.test(tokenId) ||
      typeof connectionId !== "string" ||
      !/^[\w-]+$/.test(connectionId) ||
      typeof repository !== "string" ||
      !new RegExp(`^${githubRepositoryPattern.source}$`, "i").test(repository) ||
      (access !== "read" && access !== "write")
    ) {
      throw invalid();
    }
    const name = repository.toLowerCase();
    const key = `${tokenId}:${name}`;
    if (seen.has(key)) throw invalid();
    seen.add(key);
    return { tokenId, connectionId, repository: name, access };
  });
}
