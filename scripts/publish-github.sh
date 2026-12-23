#!/usr/bin/env bash
# One-shot publish: push main to AhCheng91/shadepay, enable GitHub Pages (GitHub Actions source),
# wait for the deploy-pages workflow to finish, and print the live URL.
#
# Usage: bash scripts/publish-github.sh [owner/repo]   (default: AhCheng91/shadepay)
# Requirement: the empty public repository must already exist on GitHub.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${1:-AhCheng91/shadepay}"
BRANCH="main"

if ! gh repo view "$REPO" >/dev/null 2>&1; then
  echo "Repository $REPO does not exist (or the connected token cannot see it)." >&2
  echo "Create an EMPTY public repo first: https://github.com/new  (name: shadepay, Public, no README)." >&2
  exit 2
fi

if ! git remote get-url origin >/dev/null 2>&1; then
  git remote add origin "https://github.com/${REPO}.git"
else
  git remote set-url origin "https://github.com/${REPO}.git"
fi

git push -u origin "$BRANCH"

# Enable Pages with GitHub Actions as the source (best-effort, idempotent).
if ! gh api "repos/${REPO}/pages" >/dev/null 2>&1; then
  gh api -X POST "repos/${REPO}/pages" -f build_type=workflow >/dev/null 2>&1 \
    || gh api -X PUT "repos/${REPO}/pages" -f build_type=workflow >/dev/null 2>&1 \
    || echo "warning: could not enable Pages via API — enable it manually: Settings → Pages → Source: GitHub Actions" >&2
fi

echo "Waiting for the deploy-pages workflow to start…"
RUN_ID=""
for _ in $(seq 1 20); do
  RUN_ID=$(gh run list -R "$REPO" --workflow deploy-pages.yml --limit 1 --json databaseId --jq '.[0].databaseId // empty' 2>/dev/null || true)
  [ -n "$RUN_ID" ] && break
  sleep 3
done

if [ -n "$RUN_ID" ]; then
  gh run watch "$RUN_ID" -R "$REPO" --exit-status
else
  echo "warning: could not find a deploy-pages.yml run yet — check: gh run list -R $REPO" >&2
fi

OWNER=$(echo "$REPO" | cut -d/ -f1 | tr '[:upper:]' '[:lower:]')
NAME=$(echo "$REPO" | cut -d/ -f2)
echo "Live demo: https://${OWNER}.github.io/${NAME}/"
