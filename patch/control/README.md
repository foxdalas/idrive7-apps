# Dashboard patch control

Since Dashboard 0.1.15, Store installs the controller automatically as a native
companion. See [Store setup and removal](../store/BUILDING.md). The source-export
and standalone setup instructions below remain for manual research deployments.

The Dashboard 0.1.10 buttons use a Unix socket to a separately installed root
service. This implements the desired-state / observed-state / pending-change
model studied in pinned Waze on Cluster `f726a238`; it is a separate, smaller
implementation for our sealed activation plan, not a port of its whole patchd.

## Behavior

* Enable verifies the reference firmware, sealed artifacts, plan and environment,
  then atomically persists the desired state. It does not patch a running process.
* Disable removes the available ticket and persists disabled state. It does not
  undo existing runtime objects or memory edits. Disabled stays disabled over boots.
* At the next head-unit boot, before CarPlay, the root preparation step creates
  at most one ticket for that boot if enabled and verified. A daemon restart in
  the same boot does not rearm. CarPlay's own restarts therefore run stock once
  the first ticket has been consumed.
* The daemon samples `/proc` every two seconds, checks the executable path,
  PID/start-time identity, mapped bytes and unchanged guards. Denied/ambiguous
  reads produce unknown, not a claim that the patch is active. No ptrace attach,
  process signal, memory write or shell command is used by this observer.
* A continuously observed patched process for 60 seconds marks its attempt
  healthy. That proves only survival with matching sampled bytes, not working
  CarPlay, safe vehicle operation or visible map rendering.
* Three consecutive unconfirmed attempts across boots disable automatic arming.
  A ticket that was never consumed does not count as a failed patched start. Loss of
  an observed patched process, a transition back to stock, or mixed memory
  persisting for at least two seconds also disables it. A brief initial mixed
  sample can occur during loader writes and is not immediately treated as failure.
* A user can explicitly re-enable after recovery. No automatic head-unit or
  CarPlay restart is implemented. The app says a head-unit restart is required
  when desired and observed stock/patched state differ.

This policy is intentionally simpler than upstream's crash records, proven/
unproven thresholds, restart eligibility and update migration. It has only been
verified offline. A missing daemon or denied socket leaves buttons unavailable.

## Export and setup boundary

`patch/package.js` exports `control/*.js`, `elf.js`, `arm.js`,
`carplay-research-control.service`, `carplay-research-prepare.service` and
`control.json.example`. `seal.js` covers
those scripts and the activation JSON as well as native artifacts. Existing
older bundles must be re-exported and sealed; the new controller rejects a
missing activation JSON digest.

After target builds, the reviewed bundle belongs at the manifest's exact root,
currently `/var/opt/carplay-research`, owned by root and not writable by the app.
Configure `control.json` from the example with actual non-root CarPlay `uid`,
`gid`, and the numeric `uiGid` authorized to control the patch. It must be a
regular root-owned file, mode 0600. The socket is root:uiGid, mode 0660; its
runtime directory is root-owned. Every member of that group can send commands,
so group selection is an installation decision, not inferred from a UID guess.

A root oneshot preparation unit runs before CarPlay and stays completed for
the boot. The separate control daemon is ordered after CarPlay, so systemd
stops it before CarPlay during an orderly shutdown rather than misclassifying
that shutdown as a crash. Both units are pulled in by the reviewed CarPlay
drop-in, not independently enabled at multi-user startup. The dependency is
Wants, not Requires: an unavailable controller must not prevent the
stock CarPlay service from starting. The exporter preserves stock ExecStart and
restart policy. Missing/invalid configuration disarms an existing ticket where
possible and refuses control. The one-use preload check remains mandatory.
No unit installation or process startup is performed by the exporter or tests.

Use the source bundle's reviewed service/drop-in templates in the installation
workflow; do not install the application expecting it to install a root daemon.
Before removing a deployed controller, disable, confirm stock memory after the
required head-unit restart, then remove its service/drop-in through the deployment
workflow while preserving the original stock preload configuration. The separate
[deployment tool](../DEPLOYMENT.md) installs/removes a built standalone bundle;
it does not perform those service stops or restarts.

The status response also includes optional `video` diagnostics from the native
decoder's once-per-second report. It checks file age/ownership and PID/start-time
identity against the exact decoder executable. A frame counter, frame age and
reported renderer state are observations, not proof of visible map output. Older
control clients ignore the field; newer clients tolerate an older service without it.

## Protocol and persistence

Only newline-delimited `{ "version": 1, "cmd": "status|enable|disable" }` is
accepted. There are no caller-controlled paths, shell arguments, arm/prepare or
reboot commands. Requests are limited to 256 bytes, eight connections and a
2-second socket timeout. The client limits responses and ignores late replies
following hide/shutdown. The UI disables actions while busy.

`control-state.json` is atomically replaced and directory-fsynced. It records
only desired state, boot/attempt identity, observation confirmation and recovery
reason. It contains no route metadata. Corrupt state refuses control; it is not
silently treated as permission to apply a patch. Persistence errors are reported
as failures, not successful enable/disable acknowledgements.

Offline checks: `test/control_state.js`, `test/control_protocol.js`,
`test/control_observe.js`, `test/patch_control.js` and `test/rhmi.js`.
The protocol test uses an in-memory transport, and process reads use fixtures;
no root daemon, Unix socket or target process is started by these checks.

### Video failure diagnostics

Dashboard preserves the decoder feed's bounded `reason` and `page` strings
through the control service and displays them beside frame age. Older services
without these optional fields remain compatible. Invalid optional text is omitted.

Audited against the bundled corresponding source: `main.cpp` takes pictures from
`VideoProducer`, offers them to `MapFeeds`, and polls the renderer. `MapFeed::status`
distinguishes renderer connection failure, a frozen phone stream, hidden hosting,
a slot held by stock navigation or another app, and suspension under a cluster
alert. Its `page` includes decoder status. The frame ID is recorded before offering
the picture to the renderer; neither that counter nor renderer state proves visible
pixels on the physical cluster.

The shipped profile uses AVB stream `media_transport.avb_streaming.15`, targets
`map` via `/dev/shm/cluster-render/render.sock`, and enables the cluster feed.
It leaves BMW guidance enabled and the decoder's custom turn card off. Seeing
stock manoeuvre guidance therefore does not establish that the video path works.
A capture from the failed vehicle run is still needed to select the actual cause.
