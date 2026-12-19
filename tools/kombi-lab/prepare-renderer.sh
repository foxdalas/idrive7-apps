#!/bin/sh
# Build open-source RAMSES only; no firmware is executed or modified.
set -eu
if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then echo 'Usage: prepare-renderer.sh /absolute/private/workdir [october|december]' >&2; exit 2; fi
case "$1" in /*) ;; *) echo 'Use an absolute work directory' >&2; exit 2;; esac
work=$1
case "${2:-october}" in
 october) pin=f394d76833b7bfe7155bd511cd600992886867cc ;;
 december) pin=4a40bfe18c6dba2aad5b15b760e345284e0df44d ;;
 *) echo 'Unknown SDK candidate' >&2; exit 2 ;;
esac
mkdir -p "$work"
if [ ! -e "$work/sdk" ]; then git clone https://github.com/bmwcarit/ramses.git "$work/sdk"; git -C "$work/sdk" checkout --detach "$pin"; fi
if [ "$(git -C "$work/sdk" rev-parse HEAD)" != "$pin" ]; then echo 'SDK checkout does not match pinned revision' >&2; exit 2; fi
if [ -n "$(git -C "$work/sdk" status --porcelain --untracked-files=no)" ]; then echo 'SDK has local changes' >&2; exit 2; fi
git -C "$work/sdk" submodule update --init external/glslang
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
docker build --platform linux/amd64 -t dashboard-kombi-render-experimental -f "$here/Renderer.Dockerfile" "$here"
mkdir -p "$work/build"
docker run --rm --platform linux/amd64 --network none --cpus=6 --memory=6g \
 -v "$work/sdk:/src:ro" -v "$work/build:/build" -w /build dashboard-kombi-render-experimental \
 cmake -G Ninja -Dramses-sdk_BUILD_TESTS=OFF -Dramses-sdk_BUILD_SMOKE_TESTS=OFF \
 -Dramses-sdk_BUILD_EXAMPLES=OFF -Dramses-sdk_BUILD_DEMOS=OFF -Dramses-sdk_ENABLE_DLT=OFF \
 -Dramses-sdk_ALLOW_CUSTOM_FREETYPE=OFF /src
docker run --rm --platform linux/amd64 --network none --cpus=6 --memory=6g \
 -v "$work/sdk:/src:ro" -v "$work/build:/build" -w /build dashboard-kombi-render-experimental \
 ninja -j6 ramses-scene-viewer-x11-egl-es-3-0
