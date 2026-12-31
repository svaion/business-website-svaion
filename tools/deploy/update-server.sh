#!/usr/bin/env bash
# Runs on the Lightsail server as the forced command of GitHub's deploy key (README, "Deploying to Lightsail").
# The deploy job sends the commit it tested and the digests of its two images, and on stdin a token that can read this repo's images until the job ends.
# This downloads that commit's images and starts them. It never builds: the server is too small, and other sites share it.
# The braces make bash read the whole script before running it, so a pull that changes this file is safe.
{
  set -euo pipefail
  digest='sha256:[0-9a-f]{64}'
  [[ "${SSH_ORIGINAL_COMMAND:-}" =~ ^([0-9a-f]{40})\ ($digest)\ ($digest)$ ]] || { echo "expected a commit SHA, then the site and projects image digests" >&2; exit 2; }
  sha="${BASH_REMATCH[1]}"
  # By digest, because a tag can be overwritten with an image that was never tested.
  registry=ghcr.io/svaion/business-website-svaion
  site="$registry/site@${BASH_REMATCH[2]}"
  projects="$registry/projects@${BASH_REMATCH[3]}"
  IFS= read -r token && [ -n "$token" ] || { echo "expected a registry token on stdin" >&2; exit 2; }

  cd "$(dirname "$(realpath "$0")")/../.."
  exec 9>/tmp/svaion-deploy.lock
  flock 9   # one deploy at a time

  git fetch --quiet origin main
  git merge-base --is-ancestor "$sha" origin/main || { echo "$sha is not on main" >&2; exit 2; }
  if [ "$sha" != "$(git rev-parse HEAD)" ] && git merge-base --is-ancestor "$sha" HEAD; then
    echo "a newer commit is already deployed: $(git rev-parse --short HEAD)"   # never a rollback
    exit
  fi

  # The login goes in a folder of its own, so it can't replace the one the server's other sites use.
  login="$(mktemp -d)"
  trap 'rm -rf "$login"' EXIT
  docker --config "$login" login ghcr.io --username github --password-stdin <<< "$token" > /dev/null 2>&1 || { echo "ghcr.io refused the login" >&2; exit 1; }
  docker --config "$login" pull --quiet "$site"
  docker --config "$login" pull --quiet "$projects"

  # Nothing running has changed until here. compose.yaml knows the images by their short names.
  git merge --ff-only --quiet "$sha"
  docker tag "$site" svaion-site
  docker tag "$projects" svaion-projects
  docker rmi "$site" "$projects" > /dev/null   # only the long names, so old images can be pruned

  # --wait fails unless the new containers report healthy.
  docker compose up --no-build --detach --wait
  docker image prune --force > /dev/null
  echo "deployed $(git rev-parse --short HEAD)"
  exit
}
