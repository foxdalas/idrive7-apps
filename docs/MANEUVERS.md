# Projected maneuvers on iDrive 7

## What the two programs establish

The 000056E8 030_016_002 and 036_010_004 CarPlay programs each contain a navigation conversion signature with an iAP guidance update, maneuver information, ordinal, event ID and a BMW GuidanceEventUnion output reference. A separate roundabout conversion signature has the same inputs and output. Both programs name updateEventsOnRouteAsync, successful lane conversion, remaining distance to a maneuver and distance between maneuvers. Diagnostic signatures for filling formatted distance include intersections, branches and roundabouts. These observations establish conversion support in the programs. They do not prove which app supplies each value or when it is published.

## The missing link

In 000056EE 036_010_004 the ProjectedModeGuiding update takes an array of GuidanceEventUnion. This is a producer method. Its inputs cannot be treated as subscription callbacks. The same union is the maneuver member of Guidance.conclusiveDart, which has a getter and a notifier. ProjectedModeGuiding has no corresponding dart field. Neither inspected program contains the exact ConclusiveDart literal. The catalogue does not establish that phone maneuvers reach the Guidance field. Both interfaces independently declare currentLaneGuiding with the same type.

For the next authorized read-only observation, compare provider and guidance state to a fresh dart before, during and after phone guidance, then repeat with native guidance. Record variant, reliability, unit and lane row count separately. The original minimal observation plan excludes route text, precise location, destination and raw responses. The normalized in-memory diagnostic capture described below additionally retains description fragments for replay. A shared type or a current provider alone cannot attribute a stale event to a phone. Dashboard 0.1.3 does not read the dart or lanes.

## Consequences for compact guidance

* Intersection has direction, Branch has branchType, Roundabout has exitNumber, exitAngle and driveDirection. A fixed roundabout arrow cannot convey all of these cases.
* All three inherit formattedDistance, combinedManeuverType and maneuverRestriction via GuidancePanel, plus uid and unreliable via GuidanceEvent. Treat UInt64 identifiers losslessly. Reject imprecise JavaScript numbers. A combined turn needs sequence handling.
* FormattedDistance uses navigation.CommonTypes.DistanceUnit. METER is 4 and KM is 1. In navigation.externalize.commontypes.CommonTypes.DistanceUnit, code 4 means YARD and 1 means MILE_UK. Never select by short type name. rawDistance has no verified unit here.
* The remaining distance to the next turn, interval between turns, inherited distanceToDestination and waypoint distance are different candidates. Do not substitute one for another. Do not infer the meaning of formattedDistance from the name alone.
* Lane rows include recommendations and vehicle position indices. Neither index establishes which maneuver they belong to. Suppress stale or uncorrelated lanes and avoid a duplicate cue whenever the phone image or BMW timeline already contains one.

## Reproduction

Use the verified local catalogue image and directory containing both CarPlay images. No vehicle, firmware execution or credentials are required.

```sh
python3 test/maneuver_contract.py "$OAP_IMAGE" "$MGU_DIR"
python3 test/maneuver_limits.py "$OAP_IMAGE"
```

## Junctions over a CarPlay map

The [BMW i4 demonstration](https://www.macrumors.com/2021/09/03/bmw-i4-Integrated-carplay-instrument-cluster/)
shows Apple Maps and directions on the cluster with separate HUD prompts.
[Apple's vehicle integration guidance](https://developer.apple.com/videos/play/wwdc2023/10150/)
distinguishes the cluster video stream from guidance metadata. The
[angles of other roads](https://developer.apple.com/documentation/carplay/cpmaneuver/junctionelementangles)
exclude the exit angle. An app may also supply a
[junction image](https://developer.apple.com/documentation/carplay/cpmaneuver/junctionimage).
Neither that API nor the CarPlay dashboard image establishes bitmap access on ID7.

The 036_010_004 catalogue declares 31 ManeuverGeometry values for Branch and
Intersection. Both reviewed CarPlay programs have diagnostics for junction type,
element angles and exit angle and reference the BMW geometry type. These are
independent static observations. RoadLinks describes entry and exit, insufficient
to infer all other branches. No live geometry or overlay grant has been observed.

The detailed renderer accepts one normalized junction on the current maneuver.
Require unreliable=false, combined=false and junction.confirmed=true. The host
must verify the same provider, route, maneuver and lifetime before setting these
flags. Discard geometry on reroute. Never infer it from road text or lanes.

* Use geometry with the symbolic BMW name for simple two- or three-way forks or
  a left/right exit followed by a two-way fork. The first direction must match
  the turn. The legacy exit icon represents a right exit. Use left for a left exit.
* Alternatively use type=intersection, exitDegrees and otherDegrees. These are
  **normalized** integer degrees clockwise from straight ahead, excluding the
  approach. The host must establish angle conventions before conversion. Angles
  beyond ±135° or less than 25° apart are outside this diagram's readable range.
* Schematics are symbolic. No grade separation, ramp shape or lane connectivity
  is inferred. Other cases retain the basic cue. Compact mode remains unchanged.

Run `node test/junction.js` offline. To preview, supply a synthetic 1088×480 PNG
as the first argument and pipe stdout to `rsvg-convert -o build/junction.png`.
For a parked comparison use the same route with Apple Maps and the intended
third-party app. Compare map-only versus embedded guidance, presence of the
matching branch, geometry and lanes, then withdrawal on reroute and route end.
Do not enable a second cue if the stock timeline or source already carries one.

## Dashboard integration

Version 0.1.11 also reads native lanes and adds a host-bound renderer bridge;
see [native renderer connection](NATIVE-RENDERER.md) for its API and remaining
live integration limits. The historical 0.1.9 dart integration is described below.

Dashboard 0.1.9 includes `maneuvers.js` in the store build and grants read access
only to `Guidance.conclusiveDart`. The existing bounded navigation poll reads it
while the page is visible. The former Previous row now shows the current maneuver;
`dashboard.currentManeuver()` exposes a copied normalized snapshot, including text
fragments from the native description, combined-maneuver position, restriction,
roundabout exit/angle/side and formatted distance. Missing fields remain null.
UInt64 identifiers are accepted only as lossless decimal strings or safe integers.
Unsupported union variants and unreliable panels are hidden.

The snapshot requires ACTIVE guidance, CAR_PLAY provider, projected guidance and
metadata availability in the same polling result. These are independent reads,
not an atomic frame or proof that the dart belongs to that CarPlay route. A failed
read, recalculation, inactive route or missing flag clears it; hiding/shutdown
clears the session. Polls start two seconds after the previous bounded read ends.
The native timestamp is not used as a freshness guarantee: repeated successful
getters can return cached data. Target validation must establish delivery and
freshness before using this for cluster guidance.

Formatted distance is retained with the verified navigation unit enum. Unverified
`rawDistance` is not converted into meters. This getter supplies one conclusive
maneuver, not an ordered route queue; description fragments are not asserted to
be street names. No lane association, ETA, or display ownership is inferred.
The existing cluster renderer and BMW guidance remain separate. The research
WOCG decoder is not enabled by this integration, and no new native hook is needed.

Offline integration check: `node test/maneuvers.js`. It exercises the typed getter
boundary through the navigation profile, monitor state and visible row, including
recalculation, source loss, malformed data, unreliable maneuvers and shutdown.

### Observation tracking and offline journal

Version 0.1.13 adds route/lane capture to journal version 2. Route identity is
read before/after each Guidance sample; changed brackets discard mixed metadata,
and changes between samples retire prior content. The journal captures normalized
lane rows and both route IDs and replays their state with maneuvers. It stops at
256 events or the 1 MiB serialized-size budget, retaining a reproducible prefix.
Version-1 journals remain readable. Matching route brackets are diagnostic
evidence, not a lane/maneuver association or a native source freshness guarantee.
The **Save diagnostic log** button explicitly saves this journal to a private
temporary directory for the app user and displays its path. It replaces that
user's previous capture, never uploads it, and reports write failures in place.
Copy the file before reboot/temporary-directory cleanup. Directory permissions
are 0700 and file permissions 0600; existing links/shared files are refused.

The monitor now separates `observedAt` (successful correlated read) from
`changedAt` (normalized content changed). Both use milliseconds from a monotonic
process clock. Identical replies do not move `changedAt`; all snapshots continue
to report `sourceFreshness: unverified`. A local epoch advances across context
changes and hide/shutdown; it is not a native route identifier.

After six seconds without a usable read the maneuver is withdrawn, including
while the next read is stalled. Six seconds is a local diagnostic policy, not a
measured BMW freshness guarantee. A failed read, context change or hide also
withdraws the maneuver. If the identical last content returns after such a gap,
`awaiting-change` keeps it hidden until the content changes. This can hide a valid
unchanged maneuver after a stop or reconnect; a changed value still does not
prove it belongs to a new route. The initial observation is accepted only as
unverified diagnostic data. No additional cluster output is authorized.

`detailedGeometry` now retains the 31 verified symbolic ManeuverGeometry values
for intersections and branches. Unknown values become null. Geometry is not
converted into guessed angles, lane advice or new cluster drawings.

The app keeps the first 256 sample/reset/expiry events in memory. Once full,
recording stops accepting events and counts omitted events; live tracking
continues. There is no automatic file write or upload. `exportDiagnostics()` on
the dashboard module returns a versioned JSON string. A host/debug integration
can save that string as `session.json`; version 0.1.13 also has the explicit save
button described above. Restarting the app starts a new capture. The export can
contain native descriptions and distances; only normalized fields and relative
times are recorded, not raw bus messages. Hiding clears the live maneuver but
retains the bounded capture until process exit.

Replay with `node tools/maneuver_replay.js session.json`. It validates the schema,
field domains, ordering and 1 MiB size bound and runs the same state machine.
The output contains one state per recorded event; `truncated: true` means later
events were omitted. The recorded prefix remains reproducible. Use
`maneuverStatus()` for the live observation/change times, epoch and state.

Tests: `node test/maneuver_session.js` and `node test/maneuvers.js`, including
exact replay, capture limits, malformed input, repeated replies, source changes,
recalculation, expiry during a stalled read and cancellation of late results.
