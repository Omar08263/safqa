#!/usr/bin/env bash
# The ONLY way to deploy the safqa-api Worker. Several agents/worktrees work on Safqa at once; a deploy from a
# feature branch or a dirty tree silently overwrites everyone else's live code (and Durable Object migrations).
# Refuses unless: HEAD == origin/main (freshly fetched) and the tree is clean. Then runs `wrangler deploy`.
# Usage: deploy/edge/deploy.sh   (needs CLOUDFLARE_API_TOKEN/ACCOUNT_ID, e.g. `set -a; . ~/.cloudflare_env; set +a`)
set -euo pipefail
cd "$(dirname "$0")/../.."
git fetch -q origin main
HEAD_SHA=$(git rev-parse HEAD); MAIN_SHA=$(git rev-parse origin/main)
if [ "$HEAD_SHA" != "$MAIN_SHA" ]; then
  echo "REFUSED: HEAD ($(git rev-parse --short HEAD)) is not origin/main ($(git rev-parse --short origin/main))." >&2
  echo "  git pull --rebase origin main && git push origin HEAD:main, then deploy from that exact commit." >&2
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ] || [ -n "$(git status --porcelain -- apps/edge apps/web/src/lib packages/shared | grep '^??' || true)" ]; then
  echo "REFUSED: working tree is dirty (uncommitted or untracked files under apps/edge, apps/web/src/lib or packages/shared)." >&2
  git status --short >&2
  exit 1
fi
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] && [ -f "$HOME/.cloudflare_env" ]; then set -a; . "$HOME/.cloudflare_env"; set +a; fi
echo "Deploying safqa-api from origin/main $(git log -1 --format='%h %s' | cut -c1-80)"
# Pin the Worker config so Wrangler cannot autoconfigure an unrelated parent-workspace assets directory.
cd apps/edge && npx -y wrangler@4 deploy --config ./wrangler.toml --message "main@$(git rev-parse --short HEAD)"
