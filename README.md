# Dashboard 0.1.16 for BMW iDrive 7

Add `foxdalas/idrive-apps` as a source in [MGU Store](https://github.com/robertnisipeanu/mgu-store#using-the-store) and select **Branch → dashboard**. The store builds Dashboard with a compatible local OAP SDK. BMW software is not included.

## Installation with the native service (0.1.15)

Install **Dashboard** once from the `dashboard` branch. Store installs
`foxdalas-dashboard-service` and its shared `cluster-render` dependency first.
Only Dashboard has an app tile; the native companion appears among Store tools.
The package includes prebuilt Linux x86-64 decoder/preload binaries and their
corresponding source archive. Docker is needed to rebuild them, not on the car.

This first native package accepts only the exact reviewed **030_016_002**
CarPlay executable and high cluster profile. Other firmware is refused before
the companion is configured. Existing upstream WOC or a standalone research
installation is not silently replaced.

1. Install/update Dashboard and complete the head-unit restart requested by Store.
2. Open Dashboard. The control service should now report its state; the patch
   starts **disabled**. Enable it explicitly and restart when the app requests it.
3. To remove or replace the native companion, disable the patch and restart first.
   Store removes the companion's services through its own installation records.
   Removing only the Dashboard app leaves dependencies installed; remove
   **Dashboard service** as well when no longer needed. The shared renderer stays.

A disabled boot leaves the stock CarPlay environment unchanged and loads no
Dashboard preload. No installer step restarts CarPlay or patches its running
process. See [native package details](patch/store/BUILDING.md). The target build
and offline tests passed; the combined installation and map output still need
vehicle validation.

## Download diagnostics from a phone (0.1.16)

Enable the car's Wi-Fi hotspot and connect the phone to it. In Dashboard press
**Save and share diagnostics**, then scroll to the address and QR image. Scan
the QR code or open the shown address and choose **Download diagnostics**.
The `.json.gz` file contains the captured navigation journal and a snapshot of
the native control service status, including video telemetry when available.
It is not a full system journal and does not include arbitrary files from MGU.

The local capture is still saved as `session.json`. If sharing fails, its path
remains shown. The downloaded archive is held in RAM only; a new Save replaces
it and invalidates the old URL. Access lasts ten minutes, ends on **Stop sharing**
or app shutdown, and requires the car's hotspot (`172.16.222.97:8476`). A home
Wi-Fi address such as `192.168.1.58` is not served. The native service opens only
that hotspot interface/port while sharing. Nothing is uploaded automatically.
The archive may contain route details; inspect it before sending it to anyone.

For an update from 0.1.15 with the patch enabled: disable it and restart the
head unit first, then update and complete Store's requested restart. The native
binaries are unchanged in 0.1.16; the companion adds diagnostic sharing.

## Parked check

Open Dashboard before starting a route on the phone. Keep Dashboard visible. Wait for the read counter to advance, start guidance, wait for two more reads and end guidance. A short video of this single screen captures the sequence. Navigation observations require no button presses. The separate patch-control rows are described below.

The navigation rows show the navigation provider and state, three flags, unknown projected video status and stream subscription status, last stream command, last requested dimensions, current native maneuver, detailed geometry, lane observations and latest navigation read time with sequence number. Times use the runtime clock.

The navigation fields are sampled with a two-second delay after each read cycle; stream commands arrive through a separate subscription. A missed or late value stays unknown. The last requested size survives a stop event. Historical values remain in memory until the app shuts down. Hiding Dashboard stops the reads and subscription. Reopening resumes them. Events occurring while hidden can be missed.

## Scope

Dashboard listens for streamCommandChanged on ProjectedModeGuiding Main_Instance without requiring or reading videoStatus. Listening means that the subscription resolved. Video status remains unknown; stream commands do not confirm a visible map, frame access or permission to draw. Native companion telemetry is available in the Native video row. No stream is requested and no cluster output is enabled.

The 036_010_004 reference catalogue confirms the instance, event structure and getter. Both reviewed CDC builds declare the broadcast but neither lists the videoStatus field. A target rejected installation of 0.1.13 because its manifest required that field; 0.1.14 removes this dependency and the runtime getter. Version 0.1.5 showed manual navigation reads on one MGU. Version 0.1.14 was installed and opened on the target, and saved a diagnostic capture; native map output remains unverified.

## Offline verification

Run with Node 8.16.2. The last three commands require private local inputs. The RHMI tests use SDK UI classes with simulated service replies.

```sh
node test/package.js
node test/status.js
node test/monitor.js
node test/stream.js
node test/session.js
node test/render_plan.js
node test/junction.js
node test/maneuvers.js
node test/maneuver_session.js
node test/package.js "$LINKED_DASHBOARD_TGZ"
node test/rhmi.js "$LOCAL_X_CALL_4_25_3_TGZ"
TEST_CACHE=1 TEST_EXPIRED=1 node test/rhmi.js "$LOCAL_X_CALL_4_25_3_TGZ"
```

Version 0.1.13 reads `Guidance.conclusiveDart` while the page is visible. The maneuver row shows a turn, branch or roundabout exit and the supplied formatted distance. Native delivery of CarPlay maneuvers still needs target validation; see [maneuver integration](docs/MANEUVERS.md#dashboard-integration).

Maneuver observations now distinguish repeated reads from changed content, expire after a read gap, and retain a bounded in-memory replay journal. See [capture and replay](docs/MANEUVERS.md#observation-tracking-and-offline-journal) and the [030/036 native guidance comparison](docs/NATIVE-GUIDANCE.md).

## Consolidated dashboard sources

This checkout contains the Dashboard app, native maneuver tracking/replay,
`patch/` startup loader and activation profiles, `on-ramp-036` backport, WOCG
metadata research, and their tests. The imported patch work no longer requires
the separate `carplay-activation` worktree. Existing app/renderer sources were
preserved during consolidation.

`make test` runs the application and patch offline checks with Node 8.16.2 and a
host C/C++ compiler. Optional checks and the two build artifacts are described
in [INTEGRATION.md](docs/INTEGRATION.md). Since 0.1.15, Store builds the app and
installs its prebuilt native dependency. Installation leaves the patch disabled.
The standalone source-package workflow remains available for development.
No proprietary firmware or SDK is included.

The native patch uses pinned GPL components with preserved notices and integrity
records in [third_party/idrive-apps](third_party/idrive-apps/README.md).

## Patch controls (0.1.13)

Dashboard now has a patch status row and **Enable patch / Disable patch** buttons.
They connect to the root control service installed automatically by Store since
0.1.15. Until the installation restart completes, controls may be unavailable.
Installing the package does not enable the native patch. An enabled/disabled change takes effect after a head-unit restart;
the app does not restart CarPlay or the head unit. Desired state and observed
memory state are shown separately.

The controller keeps disabled state across boots, checks the sealed bundle
before arming, and suspends unconfirmed/failed attempts. This implementation is
offline-tested, not yet validated on an MGU. See [control and recovery](patch/control/README.md)
and the [comparison with Waze on Cluster](docs/WOC-COMPARISON.md).

## Native lanes and renderer connection (0.1.13)

Dashboard now reads `Guidance.currentLaneGuiding`, preserves row identifiers,
directions, highlights and lane markers, and shows lane counts/reliability in
its diagnostic page. `currentLanes()` returns an isolated observation snapshot.
Lane observations expire and are withdrawn on hide, route context loss or failed
reads. Their association with the current maneuver remains unverified.

The new `nativeGuidance(binding)` adapter connects native maneuver geometry
and explicitly associated lane rows to the existing renderer. It requires the
display host to supply route correlation, a verified distance in meters and
deadlines. The app does not invent these from flags or `rawDistance`.
See [native renderer connection](docs/NATIVE-RENDERER.md). No live decoder/cluster
host adapter for the custom SVG overlay is supplied by this change.

## Native pipeline and deployment (0.1.13)

The map uses the existing native AVB → hardware decoder → cluster-render path;
it is not copied through the OAP app as PNG. A new **Native video** row reports
the decoder's frame counter/age and renderer state through the control service.
The controller rejects stale reports, wrong owners and changed process identity.
These observations do not prove physical display output or authorize extra cues.

Native guidance observation is enabled while the replacement card and hooks stay
off. This restores upstream's yielding behavior when a BMW route is active.

The native source bundle now includes the matching renderer, units and an
explicit disabled-by-default installer/remover. It refuses to overwrite an
existing shared renderer/WOC installation. See [deployment](patch/DEPLOYMENT.md).
The 0.1.15 Store companion ships the built decoder and preload and uses the
shared renderer dependency. The standalone workflow above remains separate.
Vehicle checks are still required; source export and offline tests start no
target services.

## Route-aware capture (0.1.13)

The app reads `Guidance.currentRoute` before and after each Guidance metadata
sample and shows the resulting native session/route IDs. A changed route during
the reads discards that maneuver/lane sample. A route change between samples
retires old observations, including identical cached content returned afterward.
Equal IDs do not prove phone attribution, lane/maneuver association or freshness.

`exportDiagnostics()` now returns a version-2 journal including normalized lanes
and route brackets, limited to 256 events and 1 MiB. Replay accepts both versions
and restores the lane/route state as well as maneuvers. **Save diagnostic log**
writes the capture only on a click, to a private `foxdalas-dashboard-capture-UID/session.json`
directory under the system temporary directory; the button shows the full path.
It replaces the previous saved capture for that app user, and the system may
remove it at reboot. There is no automatic file write or upload. Renderer bindings now require a matching stable native
route bracket in addition to the host's independently verified correlation.
