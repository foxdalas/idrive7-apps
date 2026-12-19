# Native installation and removal

Dashboard 0.1.15 uses the Store companion package described in
[Store installation](store/BUILDING.md). One app installation pulls in the
native service and shared renderer. Store owns the units and CarPlay drop-in.

The `deploy.js` workflow below is the older, explicit standalone installer.
It is not used by the Store package; existing standalone installations require
migration before Store installation and are never overwritten automatically.

## Build and review

Export a new source bundle with the actual stock preload list and the verified
030 image, then build it with `sh build.sh` using the target Docker toolchain.
The build copies the matching ID7 renderer binaries and seals the runtime files,
units, drop-in and deployment script. Export alone leaves `built: false`; the
installer refuses such a bundle. Our offline tests do not run this target build.

For renderer presentation, this is a standalone installation. An existing WOC,
cluster-demo or shared cluster-render installation is a conflict. The installer
will neither stop it, replace it, nor adopt an unchecked version. Do not remove
a shared renderer used by other apps merely to bypass this check. Supporting
reuse/update of a shared renderer remains a separate integration task.

On the future target, as root, review the plan with actual numeric IDs:

```
node deploy.js plan /path/to/built-bundle CARPLAY_UID CARPLAY_GID UI_GID
```

The IDs must exist in the target passwd/group files. The UI group is the group
authorized to send control commands; all its members have that capability. If
CarPlay is running, its effective uid/gid and original LD_PRELOAD must match.
When it is stopped, those runtime checks are unavailable: review the stock
service's effective environment before exporting. Changes to service settings
made after the current process started also require that review.

The plan checks the exact firmware hash, every sealed artifact, environment
consistency, path types, existing units/drop-ins and competing native processes.
It prints the intended files and performs no writes.

## Install

```
node deploy.js install /path/to/built-bundle CARPLAY_UID CARPLAY_GID UI_GID
```

This command requires Linux root. It stages the verified runtime under
`/var/opt`, publishes it at `/var/opt/carplay-research`, and creates the owned
units and `carplay.service.d/90-dashboard-research.conf`. Original CarPlay units,
ExecStart, restart policy and other drop-ins are preserved. No ticket is created;
the initial desired state is disabled. Control configuration/state are mode 0600.

It does **not** reload systemd, start/stop services, enable units, restart CarPlay
or reboot. During the agreed maintenance procedure, reload systemd and start
the control service to make the Dashboard buttons available. Alternatively a
head-unit boot brings up the units via the CarPlay drop-in. Enabling in Dashboard
then requests a patch attempt on the *next* head-unit boot.

The native decoder handles video directly. Its source adds only process-bound
telemetry; no PNG extraction or second JavaScript renderer is started. Native
guidance observation (`guidance = 1`) lets upstream yield to a BMW route;
`turn_card = off`, `hide_bmw_guidance = 0`, and an empty hook socket preserve
native cues and do not install new guidance hooks.

## Remove and recover an interrupted install

Disable in Dashboard first. Stop the managed services and any process still
mapping the research library using the target's maintenance procedure. This
includes CarPlay if the preload is still mapped, even when no patch was applied.
Then, from outside the installation directory:

```
node /var/opt/carplay-research/deploy.js remove
```

Removal refuses enabled state, an armed ticket, running managed code, modified
owned artifacts/units, invalid receipts or unknown files inside the installation.
It removes only the recorded units/drop-in and owned runtime tree. Other CarPlay
drop-ins, original firmware and shared log directories are left intact. Apply
the systemd change and restore normal service operation through maintenance;
the remover itself does not restart anything.

A failure before publication removes its staging tree. A failure after publication
retains a disabled installation and its receipt for inspection/removal. Missing
owned unit files are tolerated during removal; modified files are preserved by
refusing the operation. A hard power loss may leave an unpublished staging
directory; it is never referenced by a service and is not automatically removed.

## Evidence

`test/deploy.js` uses only a temporary simulated root, synthetic artifacts and
fake `/proc` files. It checks installation, removal, identity/preload mismatches,
existing renderer conflicts, directory symlinks, active processes, administrator
edits and an interrupted installation. It never writes to the host's systemd
directories or executes a target binary. Target deployment remains untested.
