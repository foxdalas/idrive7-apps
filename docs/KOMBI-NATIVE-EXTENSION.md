# Extending the stock KOMBI navigation area

Goal: retain BMW gauges, modes, animations and warnings while improving CarPlay
map and manoeuvre integration. A full-panel replacement theme is outside this goal.

## New evidence from 160_002_002

The previously inspected `5c57` graphics contain navigation placeholders. The
`5c58` image has an additional LZ4 layer: an `eMMCboot` table inside an `ipk.`
container. The observed table at offset `0xa000` has header value 20 and 48
records. All 48 decode to their declared lengths (65,270,736 bytes total).
This exposes native application strings that scanning the outer segments missed.

[Evidence index](kombi-native-evidence.json) records input hashes, each decoded
record's bounds and hash, and selected string addresses. These addresses come
from the image's load table; they are not established live addresses or patch sites.
No firmware bytes are committed.

| Observed native names | What is established | What remains unknown |
| --- | --- | --- |
| `NaviBBComingRoad.Opacity`, `NaviBBLaneGuiding.Opacity`, `NaviBBGuidingLabels.Opacity` | Native image refers to opacity properties matching scene navigation objects | Call sites and conditions updating them |
| `WS_DCSM_Map...Availability`, `LoadAssets`, `DcsmLock`, `Activability`, `Visibility`, `JunctionViewLock` | Distinct named states exist for the stock map | Transition predicates, priority and actual vehicle state |
| `HmiDCSM_Map_Lock`, `HmiDCSM_Map_Unlock`, `HmiDCSM_Map_UnlockWithoutJunction` | Named map control events exist | Dispatch bindings, callers and triggering inputs |
| `HmiDCSM_LaneGuiding_UnlockExtended`, `...UnlockReduced` | Distinct extended/reduced lane guidance events exist | Their layout effects and supported CarPlay inputs |
| `ReducedGuidingMode` | A corresponding named property exists | Its type and relationship to those events |

Names alone are not a recovered state machine. In particular, `Unlock` here is a
UI/display-slot event name, not a cryptographic operation. No event has been
injected, no branch changed, and no display lock disabled by this work.

## Relationship to the current map path

Our decoder profile enables the cluster feed and retains BMW guidance. The
inspected cluster-render source configures `map` as the 1088x480 native central
map slot `0x100`, distinct from the full-screen `panel`. It also describes yielding
to the assistance view in slot `0x111`. These are upstream implementation facts,
not confirmation of the renderer configuration installed in this vehicle.

This supports keeping the current native map-area architecture while tracing its
conditions. It does not show whether missing video, slot ownership, or a stock
visibility condition caused the observed failure. Stock manoeuvres appearing
without a map does not distinguish these cases.

## Reproduction

Use the already decompressed 160_002_002 SWFL 5c58 segments (the graphics-only
`decompress.py` deliberately does not produce them):

```sh
python3 tools/kombi-lab/native_image.py /path/to/extracted /tmp/kombi-native-new \
  --lz4-library /path/to/liblz4.dylib
python3 test/kombi_native_image.py
python3 test/kombi_lab.py
```

The extractor validates table/payload bounds, rejects overlapping compressed
ranges, bounds memory and checks every decoded length. Contiguous address ranges
are scanned together, preserving strings across record boundaries. Binary output
and the full string index remain local.

Next: recover code/data references to the map and lane event names, identify the
transition inputs, and correlate those with the MGU renderer/decoder diagnostics.
Only then select an MGU-side change or a KOMBI-side change. A working stock-UI
extension and the cause of the vehicle's missing map are not yet established.
