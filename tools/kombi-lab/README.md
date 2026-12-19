# KOMBI offline lab

Local graphics extraction and replay of Dashboard's navigation observations.
This tooling is separate from the installed application and does not connect to a car.

## What runs now

- Extracts `.ramscene` and `.ramres` graphics from the observed SWFL 5c57 container in KOMBI `160_002_002`.
- Records byte offsets, SHA-256, RAMSES version, observed metadata/action-table boundaries and length-prefixed object-name strings. These names are **not a fully decoded scene graph** or evidence of signal bindings.
- Builds a self-contained HTML page with scene search, optional native screenshot gallery and journal playback.
- Converts the observed HUD serialization subset into private copies for the pinned October 2018 viewer. The adapter records every edit and source/output digest; resource files stay byte-identical.
- Playback uses the repository's actual `maneuver_session`, `maneuvers`, `lanes` and `route_identity` modules, embedded at build time. Rebuild the page after changing them.
- Accepts `session.json` v1/v2 and Dashboard diagnostics JSON/gzip archives, displays native status when present, and exports calculated states.
- Includes a clearly marked synthetic scenario for expiry, repeated observations and reset. It is not a vehicle capture.

The page can display static native captures, but does not run an interactive OEM renderer, emulate KOMBI firmware, simulate SOME/IP transport,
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


## Native capture workflow

The adapter is an experimental **offline viewing format**, not a deployable vehicle patch.
It accepts only the observed `19.0.0` / `7945ed1` layout and known object types.
The version label is retained as source provenance; the conversion manifest identifies the
actual target SDK. Never install converted files on the car.

```sh
python3 tools/kombi-lab/adapter19.py \
  /private/tmp/kombi-lab/assets /private/tmp/kombi-lab/hud-adapted
python3 tools/kombi-lab/probe-renderer.py \
  /private/tmp/kombi-renderer/build /private/tmp/kombi-lab/hud-adapted \
  /private/tmp/kombi-lab/hud-frame --capture \
  --camera-json tools/kombi-lab/hud-camera.json
python3 tools/kombi-lab/build.py \
  /private/tmp/kombi-lab/assets/inventory.json /private/tmp/kombi-lab/native.html \
  --preview /private/tmp/kombi-lab/hud-frame
```

Both adapter and probe accept `--scene HUD_Mid1.5_Navi` or `--scene VehicleFallback`.
Use separate output folders for each; repeat `--preview` to include multiple captures.
The generated HTML embeds BMPs and report JSON, so it remains fully offline. Captures contain
private OEM artwork and must stay outside the repository. Playback does not change these images.

`conversion.json` includes a decoded high-level object/resource inventory and every edit at its
original byte offset. Conversion checks section boundaries, complete high-level consumption,
counts, identities, reference types and resource table bounds. Unknown types, missing/ambiguous
effects, nonempty additional group collections and nested animation objects are rejected.
Low-level action payloads are preserved; their full semantics are **not** certified by the adapter.

Changes required by the observed subset:

- Remove the exact opaque metadata extension `0001000000010000`; its semantics remain unknown.
- Resolve GeometryBinding effect content hashes to the corresponding high-level resource IDs.
  Low-level hashes and the resource file are unchanged.
- Translate RenderGroup, RenderPass and TextureSampler type IDs for the October SDK.
- Omit the empty additional RenderGroup collection unsupported by that SDK.

The viewer's remote camera uses the display viewport, so the authored `1×1` camera viewport
is not the cause of the black screenshot. The SDK combines the scene camera with the display
camera. `hud-camera.json` sets an identity display view and an explicit orthographic frustum;
copying the scene's camera transform into the display camera applies it twice and hides geometry.
This camera is a chosen offline viewing configuration, not a measured vehicle display calibration.

The probe waits up to 20 seconds for `RENDERED`, then requests a screenshot using the stock SDK
console. The viewer still has its 30-second execution limit. `result.json` includes dimensions,
nonblack pixel count/bounds and a capped color count. Those metrics distinguish an empty capture
from visible geometry, but do not validate the design or establish delivery of navigation/video.
`frameVerified` deliberately remains false. Warning-only SDK validation summaries are recorded
separately; parse errors and validation `ERROR:` entries still prevent `sceneLoaded` success.

## Observed compatibility results (2026-12-19)

Input: KOMBI `160_002_002`, all extracted graphics identify RAMSES `19.0.0`, source hash `7945ed1`.
The 38 files are 19 scene/resource pairs. Independent decompression produced identical files.
All 19 scene action tables passed structural bounds/offset checks. Captures below use the
unmodified pinned October SDK, Mesa software rendering and `hud-camera.json` at 1280×480.

| Scene | Conversion / native result | Actual captured content |
| --- | --- | --- |
| `HUD_High3_Navi` | 45 high-level objects, 11 edits; loaded and RENDERED | Gray navigation rectangle, 70,452 nonblack pixels. No map or arrows. |
| `HUD_Mid1.5_Navi` | 29 objects, 9 edits; loaded and RENDERED | Gray navigation rectangle, 23,976 nonblack pixels. No map or arrows. |
| `VehicleFallback` | 136 objects, 27 edits; loaded and RENDERED | OEM vehicle artwork, background and effects, 244,203 nonblack pixels. Multiple states overlap; no state controller is connected. |
| Other 16 pairs, including BMW main scenes | Rejected before output: unsupported resource type 67 | OEM font/text representation is not implemented. No claim of main cluster rendering. |

Earlier probes established that the unconverted files are incompatible: October's loader fails
at the metadata marker; removing that extension alone then fails to resolve geometry effects.
December's loader rejects a resource type. Public 24.0.1 source rejects differing major/minor
versions. `--experimental-metadata-layout` is retained only to reproduce the earlier failure;
use the strict adapter for the supported subset.

These captures establish that actual scene geometry and resources can be rendered by the public
SDK after explicit conversion. They are **not** a KOMBI emulator, a complete dashboard simulator,
or proof that the CarPlay patch delivers video. Remaining work includes font/text support for
main scenes, state visibility, verified signal bindings and a video input path.
