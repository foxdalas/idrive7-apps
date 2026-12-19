# CarPlay improvements and evidence

The memory patch exposes and configures existing MGU behavior. It cannot grant
phone-app entitlements, turn an arbitrary app into a navigation app or establish
support for a protocol the vehicle-side stack does not implement.

| Capability | Current implementation | Remaining evidence/work |
| --- | --- | --- |
| Second screen on variant 7 | Full 030 startup plan; 036 variant-only experiment | Negotiated stream and visible panel, firmware/cluster match |
| Map without a route | Initial cluster map URL plus map-only ShowUI in 030 | Each phone app, reconnect, stop-route versus display withdrawal |
| Useful geometry without narrow alignment strip | Explicit validated geometry; 504×368 reference safe area | Actual frame/view/crop and per-app layout, no assumed calibration |
| Native BMW guidance alongside phone map | External card/hooks disabled; guide hold disabled in producer | Cue ownership, duplicate suppression, lanes, stale cue handling |
| Restart after failed patch trial | One-use persistent startup ticket | Linux target loader and failure behavior; no production watchdog policy |
| Recover video after receiver/decoder loss | Upstream stream health retained | Locate and invoke a supported keyframe/restart path without killing CarPlay |
| Adaptive view/appearance | Not implemented | Trace available view-area, day/night and layout negotiations |
| Rich maneuver metadata | Dashboard reads native conclusiveDart with observation tracking and replay; separate WOCG ordered model | Native CarPlay delivery/freshness unverified; WOCG receiver and binding absent |
| 036 on-ramp classification on 030 | Opt-in on-ramp-036 startup plan; generated instructions tested offline | Target loader and rendering validation |
| Lanes/HUD metadata | Native producer retained, no new bridge | Which fields MGU receives/exposes, timestamps and presentation ownership |
| Full route sharing with vehicle | Not implemented | Vehicle-side protocol, app eligibility, driver consent and receiver delivery |
| CarPlay Ultra | Not implemented; no supported migration path established | A separate vehicle integration, not an outcome of the present patch |

Apple documents secondary navigation displays, vehicle presentation parameters
and iAP2 metadata in [Optimize CarPlay for vehicle systems](https://developer.apple.com/videos/play/wwdc2023/10150/).
The [CarPlay Developer Guide](https://developer.apple.com/download/files/CarPlay-Developer-Guide.pdf)
describes instrument-cluster scenes, maneuver sharing and route sharing in
supported combinations. These app-side APIs do not show that this MGU firmware
implements the corresponding vehicle endpoint. Apple's
[CarPlay Ultra announcement](https://www.apple.com/newsroom/2025/05/carplay-ultra-the-next-generation-of-carplay-begins-rolling-out-today/)
describes integration developed with automakers, rather than a flag for older
head units.

Keep improvements separable: a profile must state which sites it requires and
refuse unsupported firmware. Prioritize a verified visible stream and correct
geometry, then lifecycle/keyframe recovery, then richer native metadata. Treat
route sharing and Ultra as separate research questions. Do not equate feature
names or strings in a binary with working protocol support.

The [maneuver metadata model](../patch/metadata/README.md) is implemented and
tested offline; it is not connected to the application or a live source yet.

The [Dashboard native adapter](MANEUVERS.md#dashboard-integration) is connected to the application. It is separate from the WOCG model above. Both now live in the `dashboard` checkout alongside the [native backport](../patch/backports/README.md).

## Deferred display setting

The user requested the supplied reference image's wide map under the BMW gauges,
with a top maneuver card and a lower route summary, as a **later option in settings**.
It is not the current default or part of the current route/capture change. The
image alone does not establish its map provider or whether the cues belong to
the video or a separate layer. Investigate crop/safe-area behavior in the native
1088×480 map slot; the separate 1920×720 panel is above the gauges and is not an
equivalent background. Preserve stock instruments and warning presentation.
