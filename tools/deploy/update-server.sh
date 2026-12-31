#!/usr/bin/env bash
# Runs on the Lightsail server as the forced command of GitHub's deploy key (README, "Deploying to Lightsail").
# The deploy job sends the commit it tested, and on stdin a token that can read this repo's images until the job ends.
# This downloads that commit's images and starts them. It never builds: the server is too small, and other sites share it.
# The braces make bash read the whole script before running it, so a pull that changes this file is safe.
{
  set -euo pipefail
  sha="${SSH_ORIGINAL_COMMAND:-}"
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "expected a 40-character commit SHA" >&2; exit 2; }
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
  DOCKER_CONFIG="$(mktemp -d)"
  export DOCKER_CONFIG
  trap 'rm -rf "$DOCKER_CONFIG"' EXIT
  registry=ghcr.io/svaion/business-website-svaion
  docker login ghcr.io --username github --password-stdin <<< "$token" > /dev/null 2>&1 || { echo "ghcr.io refused the login" >&2; exit 1; }
  docker pull --quiet "$registry/site:$sha"
  docker pull --quiet "$registry/projects:$sha"

  # Nothing running has changed until here. compose.yaml knows the images by their short names.
  git merge --ff-only --quiet "$sha"
  for name in site projects; do
    docker tag "$registry/$name:$sha" "svaion-$name"
    docker rmi "$registry/$name:$sha" > /dev/null   # only the long name, so old images can be pruned
  done

  # --wait fails unless the new containers report healthy.
  docker compose up --no-build --detach --wait
  docker image prune --force > /dev/null
  echo "deployed $(git rev-parse --short HEAD)"
  exit
}
