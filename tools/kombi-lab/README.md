# KOMBI offline lab

Local graphics extraction and replay of Dashboard's navigation observations.
This tooling is separate from the installed application and does not connect to a car.

## What runs now

- Extracts `.ramscene` and `.ramres` graphics from the observed SWFL 5c57 container in KOMBI `160_002_002`.
- Records byte offsets, SHA-256, RAMSES version, observed metadata/action-table boundaries and length-prefixed object-name strings. These names are **not a fully decoded scene graph** or evidence of signal bindings.
- Builds a self-contained HTML page with scene search, optional native screenshot gallery and journal playback.
- Provides an explicit main-scene static mode that combines Init/Main resources, inventories text dependencies and omits dynamic text while retaining its transforms. Mesh-name filters isolate graphic layers.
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
effects, nonempty text group collections in the strict subset and nested animation objects are rejected.
Low-level action payloads are preserved; their full semantics are **not** certified by the adapter.

Changes required by the observed subset:

- Remove the exact opaque metadata extension `0001000000010000`; its semantics remain unknown.
- Resolve GeometryBinding effect content hashes to the corresponding high-level resource IDs.
  Low-level hashes and the resource file are unchanged.
- Translate RenderGroup, RenderPass and TextureSampler type IDs for the October SDK.
- Omit the empty RenderGroup text collection between the mesh and nested-group collections. Main-scene inspection established that this previously unidentified list contains text object IDs.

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
| Other 16 pairs in the strict adapter, including BMW main scenes | Rejected before output: unsupported resource type 67 | Use the separate, explicitly incomplete static mode below for the tested main scene. Full font/text rendering is not implemented. |

Earlier probes established that the unconverted files are incompatible: October's loader fails
at the metadata marker; removing that extension alone then fails to resolve geometry effects.
December's loader rejects a resource type. Public 24.0.1 source rejects differing major/minor
versions. `--experimental-metadata-layout` is retained only to reproduce the earlier failure;
use the strict adapter for the supported subset.

These captures establish that actual scene geometry and resources can be rendered by the public
SDK after explicit conversion. They are **not** a KOMBI emulator, a complete dashboard simulator,
or proof that the CarPlay patch delivers video. Remaining work includes font/text support for
main scenes, state visibility, verified signal bindings and a video input path.


## Main-panel static mode: dynamic text is omitted

`static19.py` is a separate diagnostic path. It does not silently broaden the strict adapter.
The tested pair is `BMW_AG_Combustion_Main` with `BMW_AG_Combustion_Init` shared resources.
The main file alone is insufficient: appearances and font cascades refer to Init resources.

```sh
python3 tools/kombi-lab/static19.py \
  /private/tmp/kombi-lab/assets /private/tmp/kombi-lab/main-static \
  --shared BMW_AG_Combustion_Init
python3 tools/kombi-lab/probe-renderer.py \
  /private/tmp/kombi-renderer/build /private/tmp/kombi-lab/main-static \
  /private/tmp/kombi-lab/main-frame --scene BMW_AG_Combustion_Main --capture \
  --camera-json tools/kombi-lab/hud-camera.json

# Isolate meshes whose full path contains ACC (case insensitive).
python3 tools/kombi-lab/static19.py \
  /private/tmp/kombi-lab/assets /private/tmp/kombi-lab/main-acc \
  --shared BMW_AG_Combustion_Init --mesh-name-contains ACC
python3 tools/kombi-lab/probe-renderer.py \
  /private/tmp/kombi-renderer/build /private/tmp/kombi-lab/main-acc \
  /private/tmp/kombi-lab/acc-frame --scene BMW_AG_Combustion_Main --capture \
  --camera-json tools/kombi-lab/hud-camera.json

python3 tools/kombi-lab/build.py \
  /private/tmp/kombi-lab/assets/inventory.json /private/tmp/kombi-lab/main.html \
  --preview /private/tmp/kombi-lab/main-frame --preview /private/tmp/kombi-lab/acc-frame
```

Different captures of the same scene appear in the variant selector. Duplicate directories are
rejected. The page labels dynamic-text omissions and black captures; its images remain static
while the Dashboard model replays events.

The observed main scene contains 40 TextNode objects (type 68), 40 styles (69) and 40 UTF-32
string objects (93). Their string/style/appearance references resolve, and all font cascades
resolve against the combined Init/Main resources. Seven font resources (67) use two observed
representations, tagged 1/2 and backed by low-level payload types 7/8. Their rendering is **not**
implemented here. Style size/flags values and three trailing TextNode words are recorded;
unknown semantics are not inferred. Default strings such as `00` are authored data, not telemetry.

The static conversion:

- Deduplicates shared resources, rejects conflicting IDs/payloads, assigns file-local object IDs,
  rebuilds offsets and retains ordinary resource payload bytes. Font records/payloads are omitted.
- Replaces each TextNode with a non-drawing GroupNode retaining its ID, transform and hierarchy.
  Removing these nodes outright breaks parent/child resolution.
- Removes text styles, strings, text-only appearances and text RenderGroup memberships.
  Keeping orphaned text appearances produces missing-sampler validation errors, so they are not
  disguised as warning-only success. Static lettering baked into textures remains visible.
- Applies the strict adapter to the intermediate scene, recording both conversion stages.
- Optionally clears only the `isVisible` byte in known CompoundRenderable actions for unselected
  meshes. Matching meshes retain original visibility. Filters are ORed, unmatched filters fail,
  and filtering does not represent a vehicle signal or enable a hidden state.

`conversion.json` records original scene/resource digests, resource assignments, omitted text,
font dependencies, structural changes, visibility byte edits and strict compatibility edits.
Before rendering, the probe checks that the manifest matches both input files and carries its
limitations into `result.json` and the gallery.

Verified with the unchanged October SDK and the same offline camera:

| Main-scene variant | Native result | Nonblack pixels at 1280×480 |
| --- | --- | --- |
| Original graphic visibility, dynamic text omitted | Loaded, validated without ERROR entries, RENDERED; panel artwork and overlapping state graphics | 355,424 |
| Mesh path contains `ACC` | Loaded and RENDERED; assist-system artwork, 622 originally visible meshes hidden | 228,197 |
| Mesh path contains `Navi` | Loaded and RENDERED, but entirely black; 720 originally visible meshes hidden | 0 |

The Navi capture is retained as a negative result. It does not prove a broken video pipeline or
absence of navigation support: runtime state, dynamic geometry and video input are not connected.
These experiments do not establish which KOMBI state the installed CarPlay patch activates.
Only the stated BMW main pair has been native-tested in this mode; other themes need separate
compatibility checks. The remaining work is text rendering, state control and verified integration
of recorded navigation observations with scene objects.

## Navigation graph evidence and live cue playback

The lab now renders the application's **cue component** through the unmodified production chain
`native_guidance.build → guidance.guidance → map.cue`. It embeds the application's Liberation Sans
Regular/Bold fonts. The component is cropped in its own map-local coordinate system and shown
separately from the static OEM capture. It does not call `map.compose`, provide a video frame,
authorize a physical surface, send SOME/IP, or attach geometry to KOMBI. A visible cue is not proof
that the full vehicle display pipeline would show it.

Select **Учебный сценарий**, then step or play. The authored fixture demonstrates a right fork,
three lanes, independent lane expiry, decreasing distance, a left maneuver, cue expiry and reset.
**Компактно** uses the actual application's compact layout. Playback preserves the paused virtual
time, so resuming does not revive expired lanes. All fixture associations are explicitly synthetic.
Loading any journal discards the previous associations, including those from the demo.

For imported vehicle journals the cue stays hidden unless an explicit offline binding is supplied.
The existing application's route/UID/epoch/time/distance/lane checks still apply. The lab never
converts an unknown raw distance, chooses an arbitrary lane row, or silently treats a getter reply
as permission to display an overlay. Returned diagnostic state always has
`vehicleDisplayAuthorized: false` and `oemBinding: "unverified"`.

**Экспорт привязки** exports the current fixture/user bindings, or a template containing one `null`
per event. **Открыть офлайн-привязку** imports a JSON sidecar:

```json
{
  "version": 1,
  "kind": "offline-render-bindings",
  "recordingSha256": "64 lowercase hexadecimal characters",
  "bindings": [null]
}
```

The digest is SHA-256 of UTF-8 `JSON.stringify(journal)` after parsing (for a diagnostics archive,
its `navigation` object), not of the original compressed/file bytes. The bindings array must match
the event count. Non-null entries use the application's `native_guidance.build` binding contract:
`nativeRoute`, `maneuverUid`, `observationEpoch`, `observedAt`, `epoch`, `revision`, `index`,
`remainingMeters`, `expires`, and optional `lanes` association. Export the synthetic scenario to
inspect a complete working example. Actual associations/measurements require independent evidence;
the UI labels every imported binding as an **offline hypothesis**. The digest only prevents applying
a sidecar to the wrong journal; it does not certify its contents. Invalid sidecars preserve the
previous binding. Switching journals clears it.

Inspect an original scene's navigation groups and include them in the page:

```sh
python3 tools/kombi-lab/graph19.py \
  /private/tmp/kombi-lab/assets/BMW_AG_Combustion_Main.ramscene \
  /private/tmp/kombi-lab/navigation-graph.json
python3 tools/kombi-lab/build.py \
  /private/tmp/kombi-lab/assets/inventory.json /private/tmp/kombi-lab/playback.html \
  --preview /private/tmp/kombi-lab/main-frame \
  --scene-graph /private/tmp/kombi-lab/assets/BMW_AG_Combustion_Main.ramscene
```

The graph inspector joins high-level node handles with serialized AllocateNode/AddChild actions,
checks allocation/identity, parent uniqueness and acyclicity, and counts actual descendant meshes.
It does not infer a hierarchy from path-like names. The builder requires the scene digest to match
the extraction inventory. Unsupported node mutation layouts stop inspection.

Observed in the tested main scene: 2,405 serialized nodes. `FAS/NavigationContainer` has five children:
`NaviBBComingRoad`, `NaviBBComingRoad_MSPORT`, `NaviBBLaneGuiding`, `NaviBBGuidingLabels`, and
`NaviBBGuidingLabelsDCS`. All five have **zero children and zero descendant meshes** in this saved
scene. Their presence under FAS does not establish that our patch activates ACC. The capture alone
cannot reveal geometry supplied at runtime or by other scenes, nor the signal-to-object mapping.
This is why the lab does not draw the application's arrows into these nodes and label them OEM.

Additional verification:

```sh
node test/kombi_playback.js
python3 test/kombi_lab.py
node test/kombi_lab_browser.js /private/tmp/kombi-lab/playback.html
```

Tests cover production cue parity, lane/cue expiry, compact mode, mismatched route/binding identity,
import isolation, graph descendants/cycles/inventory identity, embedded fonts, sidecar round trips,
and preserving the independence of static native frames and the dynamic cue component.

## Native navigation control investigation

The graphics alone do not describe activation conditions. For the separately
extracted SWFL 5c58 application segments, `native_image.py` unpacks the observed
160_002_002 eMMCboot LZ4 records and indexes navigation/slot names without executing
the firmware. See [the findings and reproduction steps](../../docs/KOMBI-NATIVE-EXTENSION.md).
The index does not establish a live signal binding or authorize any patch offset.
