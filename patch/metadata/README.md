# Maneuver metadata model

Implemented: a Node 8 decoder for the pinned Cinemo hook's WOCG v1 CarPlay
update/maneuver messages and an ordered observation model. It is not a new iAP2
stack. The wire layout and enum meanings come from the attributed upstream
preload source and its guidance-hook documentation. No hook or receiver is
enabled by these modules. The bundle's guidance hook remains disabled.

The model retains the ordered list, raw maneuver type and specific label,
roundabout exit number where explicitly encoded in the type, description,
after-maneuver road, driving side, junction kind, exit angle and branch angles.
An unknown type stays unknown, with its numeric code preserved. Roundabout
exit numbers are not inferred by counting branch angles.

`distanceToManeuverMeters` is populated only for the first listed maneuver from
the route update. `distanceBetweenManeuversMeters` is the distinct information
record's value. Later distances are never accumulated into guessed distances
from the car. Display text and units are separate from numeric metres. A
missing field remains null; an explicitly empty string or zero remains empty
or zero. A missing maneuver is represented in place rather than shifting a
later instruction into its position.

## State and limits

`Model.observe(buffer, {pid,start}, monotonicMilliseconds)` accepts an already
authenticated process identity. `start` is a decimal process-start token, so PID
reuse can reset the session. A future Linux receiver must obtain credentials
from the kernel and verify the source; JSON supplied by a caller does not do
that. `snapshot(now)` advances expiry; `disconnect(now)` clears immediately.
Snapshots cannot be used as a display grant (`displayAuthorized=false`).

Only observed route state 1 is treated as active. Inactive, arrival, loading,
locating, rerouting and proceed-to-route clear prior instructions. State 1 after
a reset starts a new local generation. A different first index clears the old
first-maneuver distance even if the update supplies no replacement. An explicit
zero maneuver count clears the queue. Details arriving before an active state
cannot reactivate a route.

Source silence clears after 3 seconds. Distance/display fields have that same
lifetime independently of other traffic. Static details/list expire after 120
seconds. These are conservative research defaults, not measured iAP2 delivery
cadences. A consumer must call snapshot periodically; no hidden timer runs.
Sparse legitimate updates may therefore become unavailable until refreshed.
There is no actual route identifier or sequence number in WOCG v1. A route
replacement without an observed state transition, datagram reordering or loss
cannot always be detected; localGeneration is not a phone route ID.

The hook caps lists at 64 entries and angles at 16; a full-sized vector is
marked as possibly truncated. The angle vector has no presence flag: an empty
vector becomes unknown instead of retaining an old junction. Full route
geometry, lane recommendations, ETA, traffic and speed limits are absent from
this wire format. `lanes` and `arrival` remain null. Native sources for these
must be verified separately; currentRoad is not a destination.

## Application boundary

The planned flow is CarPlay callback -> authenticated local receiver -> model
-> application navigation state. The receiver and application binding are not
implemented here. This change does not add a card, replace BMW's guidance,
change the video pipeline or expand application service permissions.

The app's existing guidance/provider/display checks remain authoritative.
Before presentation, an adapter must establish route/source freshness and
independently know which cue is already on screen. The current model is useful
for inspecting the richer payload, testing lifecycle behavior and defining that
adapter without guessing which UI the vehicle will render.

## Offline replay

`node tools/metadata_replay.js events.jsonl` returns one snapshot per event.
No process is attached and no firmware is executed. Each line is one of:

```json
{"kind":"datagram","at":0,"pid":123,"start":"1000","hex":"...whole WOCG message as hex..."}
{"kind":"tick","at":3000}
{"kind":"disconnect","at":3001}
```

Times use one monotonic clock in milliseconds. Input is limited to 1 MiB;
messages, strings and vectors are bounded. Invalid UTF-8, truncation, duplicate
indices, unknown masks and extra bytes are refused. Malformed input does not
refresh model liveness. `node test/metadata.js` uses only synthetic messages
and tests presence semantics, two upcoming maneuvers, roundabouts, distance
separation, progression, rerouting, source changes, expiry and malformed input.
No real metadata delivery has been verified on a bench.
