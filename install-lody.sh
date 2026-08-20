#!/usr/bin/env bash

set -euo pipefail

repo_dir=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
lody_cache=${LODY_NPM_CACHE:-"${HOME:?HOME is not set}/.lody/npm-cache"}
if command -v npm >/dev/null 2>&1; then
  default_npm_cache=$(npm config get cache)
else
  default_npm_cache="$HOME/.npm"
fi
system_npm_cache=${AMP_ACP_NPM_CACHE:-$default_npm_cache}
skip_build=false
skip_prime=false

usage() {
  cat <<'EOF'
Usage: ./install-lody.sh [--skip-build] [--skip-prime]

Build this fork and install it over the amp-acp copies used by Lody's built-in
Amp provider. The original dist/index.js is preserved as dist/index.js.pre-faruix.

Options:
  --skip-build  Reuse the existing dist/index.js.
  --skip-prime  Do not initialize missing npx cache entries from npm.

Environment:
  LODY_NPM_CACHE    Override Lody's npm cache (default: ~/.lody/npm-cache).
  AMP_ACP_NPM_CACHE Override the regular npm cache (default: npm config get cache).
EOF
}

while (($# > 0)); do
  case "$1" in
    --skip-build)
      skip_build=true
      ;;
    --skip-prime)
      skip_prime=true
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

if [[ $skip_build == false ]]; then
  command -v bun >/dev/null 2>&1 || {
    echo "bun is required to build amp-acp." >&2
    exit 1
  }
  echo "Building amp-acp from $repo_dir"
  (
    cd "$repo_dir"
    bun install --frozen-lockfile
    bun run build
  )
fi

built_entry="$repo_dir/dist/index.js"
if [[ ! -f $built_entry ]]; then
  echo "Build output not found: $built_entry" >&2
  exit 1
fi

cache_roots=("$lody_cache" "$system_npm_cache")

if [[ $skip_prime == false ]]; then
  command -v npm >/dev/null 2>&1 || {
    echo "npm is required to initialize Lody's npx caches." >&2
    exit 1
  }

  for cache_root in "${cache_roots[@]}"; do
    mkdir -p "$cache_root"
    echo "Initializing amp-acp cache: $cache_root"
    if ! (
      cd "$cache_root"
      npm exec \
        --yes \
        --prefer-offline \
        --cache "$cache_root" \
        --package amp-acp \
        -- amp-acp </dev/null >/dev/null 2>&1
    ); then
      echo "Warning: cache initialization failed for $cache_root; checking existing entries." >&2
    fi
  done
fi

installed_count=0
for cache_root in "${cache_roots[@]}"; do
  for package_dir in "$cache_root"/_npx/*/node_modules/amp-acp; do
    [[ -d $package_dir ]] || continue
    target="$package_dir/dist/index.js"
    [[ -f $target ]] || continue

    backup="$target.pre-faruix"
    if [[ ! -f $backup ]]; then
      cp -p "$target" "$backup"
    fi

    cp "$built_entry" "$target"
    chmod +x "$target"

    if ! cmp -s "$built_entry" "$target"; then
      echo "Failed to verify installed file: $target" >&2
      exit 1
    fi

    echo "Installed: $target"
    installed_count=$((installed_count + 1))
  done
done

if ((installed_count == 0)); then
  echo "No amp-acp npx cache entries were found." >&2
  echo "Open Lody's built-in Amp provider once, then rerun this script." >&2
  exit 1
fi

echo "Installed this fork into $installed_count cached amp-acp package(s)."
echo "Restart Lody, open the built-in Amp provider, and click Retry."
