# Native observations and rendering

Dashboard 0.1.11 adds the missing read path for
`Guidance.currentLaneGuiding`. The read permission is included in the app
manifest and the field is sampled alongside `conclusiveDart`. A failed lane
read does not discard a valid maneuver. Both are independent getter results.

The decoder preserves lossless row UIDs, unreliable flags, lane directions
(including compound directions), highlights, additional information, markers,
recommended position and current position indices. It bounds row/lane counts
and refuses malformed or unknown enum values. It does not interpret positions
as route-event associations. No source identity is inferred from lane UIDs.

`currentLanes()` returns `{value, observedAt, changedAt, status,
sourceFreshness, maneuverAssociation, displayAuthorized}`. Freshness and
association remain `unverified`; display authorization stays false. After a
six-second read gap, failed read or context loss, an identical cached result
is withheld until it changes. Hide/shutdown cancels reads and clears the value.
The diagnostic page shows separate geometry, lane and route rows. Version 0.1.13
adds route brackets and normalized lanes to the version-2 replay journal, bounded
by both 256 events and 1 MiB. Version-1 journals remain readable.

## Connecting a trusted display host

The host can call `dashboard.nativeGuidance(binding)` to obtain the
existing `guidanceData` structure for `display.observe(...)`. The bridge does
not acquire a display, decode video, write service fields or patch a process.

A binding is host-supplied evidence about this specific observation:

```js
const binding = {
  nativeRoute: {sessionID: 12, routeHandle: 34}, // exact stable route bracket
  maneuverUid: '42',
  observationEpoch: 1, // exact epoch from maneuverStatus()
  observedAt: 100,    // exact observedAt from that snapshot
  epoch: 1,          // display epoch
  revision: 3,       // independently established route revision
  index: 0,          // associated route maneuver
  remainingMeters: 250, // verified meaning and units, not guessed rawDistance
  expires: 250,
  lanes: {           // optional, independently associated row
    rowUid: '73',
    observedAt: 100,  // exact observedAt from currentLanes()
    expires: 200,
    orderConfirmed: true,
    highlightsConfirmed: true
  }
};
const guidanceData = dashboard.nativeGuidance(binding);
// Add guidanceData to a decoded-frame snapshot, then pass the independently
// observed display link and capture time through display.observe().
```

All timestamps must use the same monotonic time base as the monitor, available
through `dashboard.navigationTime()`. The display host should use this clock
for its observations and display session; the example values above are synthetic.
A binding is not automatically produced by the diagnostic app.
The host must also verify current source delivery; successful getter reads alone
cannot supply that evidence.

The bridge refuses mismatched observation identities, expired bindings,
unreliable/combined/restricted maneuvers and unsupported directions. It does
not relabel description fragments as road names. Roundabouts and slight/hard/
U-turns are withheld by this bridge until their visual representation is
implemented accurately; they remain available on the diagnostic maneuver row.

In 0.1.13 a binding must also match the stable native route bracket from
`maneuverStatus().routeWindow`. Lanes require a stable bracket for that same
native route. The route getter is read before and after the Guidance metadata:
a route change between those reads discards the maneuver/lanes, and a change
between samples retires old observations. Missing route identity still allows
diagnostic inspection, but cannot supply a renderer binding. Equal brackets
cannot detect an A→B→A transition or cached content and do not associate a lane
event UID with a maneuver UID. Host correlation and verified distance semantics
remain necessary; this does not automatically enable a cluster overlay.

Supported symbolic junctions use the renderer's existing geometry whitelist.
Unsupported geometry falls back to the supported basic turn. Lane output
requires one explicitly selected reliable row, confirmed order/highlights and
the existing simple-arrow rules; compound or special-purpose lanes are not
reduced to misleading arrows. Duplicate row identities withhold lane output.

Display ownership, assistance takeover, crop and duplicate stock/phone cues
still pass through the existing display/provider checks. The host cannot
extend the original frame, cue or lane deadline by reusing the same frame.

## Verification and remaining integration

`test/lanes.js` exercises typed reads, normalization, read failure, expiry,
cached-result quarantine and hide/shutdown cancellation. `test/native_guidance.js`
passes normalized native inputs through the bridge and display to SVG, checking
geometry, lane output and the separate lane/cue/frame expiration stages. RHMI
tests use the local SDK to verify both new page rows.

These are offline tests, not evidence of live phone-to-cluster delivery. The
remaining live host work needs actual decoder frames, display ownership/crop
observations and a verified mapping between native events and the CarPlay route.
The native service has a separate [installer/configuration path](../patch/DEPLOYMENT.md).
Version 0.1.12 adds native decoder telemetry to Dashboard. The existing native
map path delivers frames directly to cluster-render; the missing host work here
concerns the custom SVG overlay, not that native map path.
No bench or vehicle was started for this change.
