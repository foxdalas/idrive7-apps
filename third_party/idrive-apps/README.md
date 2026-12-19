# idrive-apps reference components

Pinned at `f726a238ff0fd5933f6be4c9b9d73b533b4a7c73` from
https://github.com/robertnisipeanu/idrive-apps.

The listed files in UPSTREAM.json retain original copyright
and GPL-3.0-or-later notices. UPSTREAM.json records original hashes and the
explicit local preload change: require a durable one-use ticket before patching. LICENSE contains the license text. The locator,
x86 instruction checks, synthetic fixtures and startup preload library are
reused, not independent/clean-room implementations. Our adapter is
patch/activation.js. Runtime decoding/presentation uses the same pinned
project's waze-on-cluster and cluster-render components as external source
build dependencies; patch/package.js exports their exact source into a bundle.
No proprietary BMW binaries or headers from firmware dumps are copied here.
