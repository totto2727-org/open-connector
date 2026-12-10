# GitHub Git over HTTPS

Open Connector can relay Git Smart HTTP to github.com with an existing local GitHub connection. Git can run `ls-remote`, clone, fetch, and push using a stored Open Connector runtime bearer token. The saved GitHub credential stays on the gateway.

## Gateway setup

Create or reuse a stored runtime token whose `allowedProxies` includes `github-git`. When its `allowedConnections` list is set, include the saved GitHub connection ID. Set deployment and runtime proxy policies to permit `github`. The runtime token's `github-git` permission is independent of its GitHub REST and GraphQL permission.

Set `OOMOL_CONNECT_GITHUB_GIT_GRANTS` on the gateway to a JSON array. Each entry binds a stored runtime token ID and a local GitHub connection ID to one repository and access level. Use IDs from `GET /api/runtime-tokens` and `GET /v1/apps`. Deploy or restart the gateway to apply the setting.

```json
[
  {
    "tokenId": "<stored-runtime-token-id>",
    "connectionId": "<local-github-connection-id>",
    "repository": "totto2727-dotfiles/orca-macos-guest",
    "access": "write"
  }
]
```

Use lowercase `owner/repository` in the remote URL. Set `access` to `read` for fetch and clone, or `write` for both fetch and push. GitHub checks the saved OAuth or API-key credential's repository access, scopes, branch protection, and rulesets on each operation. Use GitHub rules to require fast-forward updates or to restrict which refs can be pushed. The gateway authorizes the Git service at repository scope.

The route is disabled with an empty grant list. The bearer must resolve to a stored runtime token, and the selected GitHub connection must store its credential locally on this gateway. Static runtime tokens, JWTs, and SaaS-managed connections cannot serve this route. Deployments with a request body size limit must allow the largest pack clients need to upload.

## Git client setup

Set the remote to `https://<gateway-host>/<optional-mount>/v1/git/github/<owner>/<repository>.git`. Supply the runtime bearer as a URL-scoped Git header. This Bash example reads the token from an existing secret environment variable and keeps it out of repository configuration and the remote URL. Use HTTPS and disable redirects for the remote.

```bash
remote='https://<gateway-host>/v1/git/github/totto2727-dotfiles/orca-macos-guest.git'

gateway_git() {
  GIT_TERMINAL_PROMPT=0 \
    GATEWAY_GIT_AUTH="Authorization: Bearer ${OOMOL_GATEWAY_RUNTIME_TOKEN:?}" \
    git -c "http.${remote}.followRedirects=false" \
      --config-env="http.${remote}.extraHeader=GATEWAY_GIT_AUTH" "$@"
}

gateway_git ls-remote "$remote" HEAD
gateway_git clone "$remote" orca-macos-guest
gateway_git -C orca-macos-guest fetch origin
```

After committing on an approved writable branch, use `gateway_git -C orca-macos-guest push origin HEAD:refs/heads/<branch>`. Keep Git and HTTP tracing disabled in the process that handles the bearer token.

For each repository, the gateway supports `GET /info/refs?service=git-upload-pack`, `GET /info/refs?service=git-receive-pack`, and the corresponding `POST /git-upload-pack` and `POST /git-receive-pack` endpoints under the remote URL. The Git responses use their native content types and byte streams. Upstream redirects are rejected and response bodies are never cached.
