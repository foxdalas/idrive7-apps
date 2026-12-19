# Experimental old public SDK build environment, not a confirmed RAMSES 19 renderer.
FROM ubuntu:18.04
RUN apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends build-essential cmake ninja-build pkg-config libx11-dev libgles2-mesa-dev libegl1-mesa-dev libfreetype6-dev libharfbuzz-dev xvfb xauth mesa-utils && rm -rf /var/lib/apt/lists/*
