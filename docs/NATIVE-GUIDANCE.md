# Reusing native guidance

Offline comparison of the available `030_016_002` and `036_010_004` CarPlay ELF
files, plus the `000056EE 036_010_004` interface catalogue. These are the builds
available locally, not a claim about the latest firmware release.

## Findings

| Evidence | 030 | 036 | Implication |
| --- | --- | --- | --- |
| CurrentLaneGuiding type and successful lane conversion diagnostic | Present | Present | Investigate native lane delivery before adding another conversion hook |
| ManeuverGeometry and junction exit-angle diagnostics | Present | Present | Reuse symbolic geometry; no need to invent a fork from road text |
| Invalid junctionElementExitAngle diagnostic | Absent | Present | Additional validation evidence; its exact conditions still need disassembly |
| estimatedTimeOfArrival diagnostic | Present | Present | ETA is not visibly new in 036; an observable field and its semantics still need tracing |
| checkAndProcessThirdPartyApps / resetThirdPartyApp signatures | Absent | Present | Candidate native lifecycle handling for third-party navigation |
| Third-party-app stopped / guidance INACTIVE diagnostic | Absent | Present | Investigate native route-end handling |
| stopGuidanceAsync diagnostic | Present | Absent | Older stop call evidence |
| stopGuidance2Async diagnostic | Absent | Present | Newer stop call evidence, not permission to invoke it |
| Exact ConclusiveDart literal | Absent | Absent | Cannot establish the CarPlay-to-dart path from these strings |

Source path strings name CarPlay `22.28.3` in 030 and `23.12.3` in 036. These are
embedded build hints, not supported version negotiation. Equal strings do not
prove equal implementation; absent strings do not prove absent functionality.
The report does not yet include call-graph or branch-level analysis.

## Observable interfaces in the 036 catalogue

* `Guidance.conclusiveDart`: getter and notifier. Already read by Dashboard.
* `Guidance.currentRoute`: getter and notifier; `sessionID` plus `routeHandle`.
  Dashboard 0.1.13 normalizes these as UInt32/UInt16 and reads the field before
  and after each Guidance metadata sample. Changed IDs discard the mixed sample;
  stable IDs are not proof of phone attribution or an atomic snapshot.
* `Guidance.currentLaneGuiding`: getter and notifier. Rows contain lane events
  with inherited `uid` and `unreliable`, lane directions, highlights, markers,
  recommended position and progress. Top-level vehicle lane index is separate.
* `ProjectedModeGuiding.currentLaneGuiding`: same declared type, getter/notifier
  and setter. Observe it independently before choosing the source; do not write.
* `ProjectedModeGuiding.activeRouteChange`: getter/notifier/setter with
  DESTINATION_CHANGED, DEVIATION and DETOUR. A reason is not a unique route ID.
* `junction3dViewEnabled` and `junction3dViewInKombiEnabled` are Guidance fields.
  Their declarations do not establish that enabling them produces a CarPlay view.

## What the UI looks like

The structures describe content, not BMW's graphics. DetailedGeometry supplies
31 symbolic geometries; CurrentLaneGuiding supplies rows and per-lane directions
and highlights. They can support an explicitly labeled schematic preview in our
renderer, but cannot reconstruct BMW's fonts, layout, animation or 3D imagery.
The inspected CarPlay program and catalogue do not provide a verified native
rendering preview. That requires matching HMI resources/rendering code or a
recorded target session. Existing `test/junction.js` exercises our schematic,
not a screenshot of the stock interface.

## Reproduction

`python3 tools/native_guidance_audit.py VERIFIED_DIRECTORY` verifies both ELF
hashes and emits the bounded evidence in [native-guidance-evidence.json](native-guidance-evidence.json).
No firmware files are included or executed. Catalogue contracts are independently
checked by `test/maneuver_contract.py` and `test/maneuver_limits.py`.

Native route identity and read-only Guidance lane normalization are now captured.
Next is live correlation, including the independent ProjectedModeGuiding lane source,
with the dart. Do not copy offsets from 030 into
036 or treat static evidence as proof of live CarPlay delivery.
