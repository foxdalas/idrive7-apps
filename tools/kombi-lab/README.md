# KOMBI offline lab

Local graphics extraction and replay of Dashboard's navigation observations.
This tooling is separate from the installed application and does not connect to a car.

## What runs now

- Extracts `.ramscene` and `.ramres` graphics from the observed SWFL 5c57 container in KOMBI `160_002_002`.
- Records byte offsets, SHA-256, RAMSES version, observed metadata/action-table boundaries and length-prefixed object-name strings. These names are **not a fully decoded scene graph** or evidence of signal bindings.
- Builds a self-contained HTML page with scene search and journal playback.
- Playback uses the repository's actual `maneuver_session`, `maneuvers`, `lanes` and `route_identity` modules, embedded at build time. Rebuild the page after changing them.
- Accepts `session.json` v1/v2 and Dashboard diagnostics JSON/gzip archives, displays native status when present, and exports calculated states.
- Includes a clearly marked synthetic scenario for expiry, repeated observations and reset. It is not a vehicle capture.

The page does not render OEM scenes, emulate KOMBI firmware, simulate SOME/IP transport,
or verify delivery of CarPlay video. A successful replay is a check of the application model.
No message-to-scene-object binding is currently established.

## Extract from the user's dump

Keep firmware, extracted resources and generated HTML outside the repository. The HTML embeds
private object names from the inventory. No OEM resources are included in these tools.
Commands below use an example private directory; output directories must not already exist.

```sh
docker build -t dashboard-kombi-graphics-unpack \
  -f tools/kombi-lab/Unpack.Dockerfile tools/kombi-lab

mkdir -p /private/tmp/kombi-lab
# INPUT is a single version directory containing matching .xml and .bin files.
docker run --rm --network none --read-only --memory=512m --pids-limit=64 \
  -v /absolute/path/KOMBI/160_002_002:/input:ro \
  -v /private/tmp/kombi-lab:/output \
  dashboard-kombi-graphics-unpack /input /output/segments

python3 tools/kombi-lab/extract.py \
  /private/tmp/kombi-lab/segments /private/tmp/kombi-lab/assets
python3 tools/kombi-lab/build.py \
  /private/tmp/kombi-lab/assets/inventory.json /private/tmp/kombi-lab/index.html
```

Open `index.html` in Chrome. No server, npm dependency or network connection is required.
Select a scene and search its names; open a journal to step or play through recorded events.
The model retains its original freshness and display-authorization restrictions.
A truncated journal is visibly marked. No synthetic events are inserted into vehicle records.

The decompressor uses UCL's bounded NRV2B API and XML source/target sizes, and only extracts
SWFL 5c57 graphics segments. It does not validate OEM signatures or the XML CRC variant.
Source-range, output-size and container checks are structural checks only.

## Experimental native scene viewer

`prepare-renderer.sh` builds public RAMSES revision
`f394d76833b7bfe7155bd511cd600992886867cc` (October 2018) by default. Pass
`december` as the second argument to reproduce revision
`4a40bfe18c6dba2aad5b15b760e345284e0df44d`. Both use the original pinned GLSLang
submodule and Linux/amd64. It builds only the X11/OpenGL ES viewer and its dependencies.

```sh
sh tools/kombi-lab/prepare-renderer.sh /private/tmp/kombi-renderer
```

Both revisions report `0.0.0-devMaster`; neither is **the original RAMSES 19.0.0 build**
(`7945ed1`) recorded in the extracted files. Compatibility must be established by loading and
validating the scene. The public 24.0.1 loader explicitly refuses differing major/minor versions;
changing a version label would not establish serialization compatibility.

Source references:

- https://github.com/bmwcarit/ramses/tree/4a40bfe18c6dba2aad5b15b760e345284e0df44d
- `client/ramses-client/impl/RamsesClientImpl.cpp` (file/resource loader)
- `framework/SceneGraph/Scene/src/ScenePersistation.cpp` (scene metadata)

## Verification

```sh
python3 test/kombi_lab.py
# Optional browser integration test, with playwright-core available via NODE_PATH:
node test/kombi_lab_browser.js /private/tmp/kombi-lab/index.html
```

The browser test checks exact state parity against Node.js, expiry/reset behavior, gzip imports,
malformed input preserving the previous record, state export, timed playback, scene search and
mobile overflow. Native scene loading is a separate experiment, not covered by this test.

Run a bounded load probe after the build:

```sh
python3 tools/kombi-lab/probe-renderer.py \
  /private/tmp/kombi-renderer/build /private/tmp/kombi-lab/assets \
  /private/tmp/kombi-lab/hud-probe
```

This runs only the open-source viewer, with software GL, no network, read-only inputs,
a 1 GiB memory limit and a 30-second viewer timeout. It records the actual log and a result JSON.
A `sceneLoaded` result still does **not** establish correct pixels; `frameVerified` remains false.
The OEM scenes are data inputs. Firmware executables are not launched.


## Observed compatibility results (2026-12-19)

Input: KOMBI `160_002_002`, all extracted graphics identify RAMSES `19.0.0`, source hash `7945ed1`.
The 38 files are 19 scene/resource pairs. A second independent decompression produced identical
files. All 19 scene action tables passed structural bounds/offset checks.

| Probe | Result |
| --- | --- |
| Public 24.0.1 source inspection | Loader rejects differing major/minor versions. Not run against OEM files. |
| December 2018 viewer, original HUD scene | OpenGL ES/llvmpipe initialized; resource loader rejected an unexpected object type. |
| October 2018 viewer, original HUD scene | Resource loading went further, but scene marker was not found at the expected position. Process ended with code 137 under the memory limit. Its misleading `Scene loaded` message is not accepted as success. |
| October 2018 viewer, temporary metadata-adapted HUD scene | Failed to resolve a referenced effect while reading a geometry binding. No frame produced. |
| October 2018 viewer, temporary metadata-adapted BMW combustion main scene | Resource loader rejected an unexpected object type. No frame produced. |

Every scene has the bytes `0001000000010000` between the name and `RAMS` marker.
Their semantics are unknown. `--experimental-metadata-layout` removes only this exact extension
from a temporary input copy after validating version, source hash and action-table layout.
It is a diagnostic experiment, **not a working conversion or approved scene renderer**. It is off
by default, original assets remain untouched, and the experiment still fails scene loading.
An adapter needs to establish the resource type layout and reference bindings as well as this
metadata extension. The object-name list alone cannot supply those semantics.

The native probe returns nonzero when loading is not confirmed, including when a legacy loader
prints success after an earlier parse error. Inspect `result.json` and `viewer.log` together.
