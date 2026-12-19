# CarPlay memory experiments

The goal is to enable and improve CarPlay's instrument-cluster display using
as much of the stock MGU path as possible. A memory patch is a research tool,
not proof that the phone stream is negotiated, visible, or correctly cropped.
No vehicle or live-process validation has been performed for this loader.

## Full activation profile (implemented, not vehicle-validated)

`activation` now resolves self-start, geometry, initial map URL, ShowUI and
FPS through the pinned upstream semantic locator. It requires the complete
profile: none of these edits is silently omitted. All eleven changed regions
resolve on the local **030_016_002** sample. On **036_010_004**, the newer
request/geometry architecture does not match; full activation refuses. Both
001 samples inspected are unsupported. The independent variant-only experiment
below still supports 030 and 036.

```sh
node patch/cli.js activation-probe /path/to/stock/carplay
node patch/cli.js activation /path/to/stock/carplay --coding 7 --out activation.json
node patch/cli.js overlay /path/to/stock/carplay --plan activation.json --out carplay.preview
node patch/cli.js preload /path/to/stock/carplay --plan activation.json --out activation.wocplan
```

The default `--presentation renderer` uses stock AVB and the upstream decoder
and cluster-render. It requests map-only content from connection, 30 FPS and
1088×480 at 138×61 mm. The reference safe rectangle is 504×368 at (286,72),
not the upstream 8-pixel alignment strip. `--geometry file.json` accepts
`{width,height,mmWidth,mmHeight,safe:{x,y,width,height}}`; frame dimensions must
be even, no larger than 1088×480, with a contained safe rectangle. This is a
reference profile, not measured geometry for the user's panel.

The decoder configuration leaves BMW guidance visible, turns the custom turn
card and guidance hooks off, disables UDP and HUD, and ignores saved upstream
user settings. Whether the phone honors map-only content and the native cue
coexists correctly remains to be observed. AVB capture, decode, RAMSES/DCSM
presentation and upstream stream-health behavior are reused, not replaced by
a newly proven native renderer.

`--presentation stock` keeps stock geometry and generates no external-decoder
configuration. It is still an **experiment**, not proof that variant 7 can use
the native receiver. It also retains the self-start redirect, whose exception
risk is inherited from upstream; it is not a verified native-lifecycle fix.

Activation plans carry the full reference SHA-256. Offline verification
normalizes declared patched regions to stock before checking that hash, so
changes elsewhere fail even with an unchanged build-id. Startup export uses
ELF virtual addresses, validates RELRO/ranges/limits and includes an unchanged
stock-sink guard. Applying activation through `memory-overlay`/`memory-revert`
is refused: static initializers and cached display capabilities require the
startup loader, not a late edit to an already-running process.

## Startup loader and source bundle

The attributed GPL preload library applies the plan before CarPlay's own
initializers. Its local modification requires a **one-use trial ticket**, which
is consumed and fsynced before any memory write. Subsequent process starts and
reboots remain unpatched until explicitly armed again. This is a research-trial
policy, not production boot recovery. The current byte patches and observed
build structures do not establish safe call behavior on the car.

The renderer profile additionally requires an AVB-joined report identifying a
live decoder process with the expected executable path. The decoder source
adds its PID to the existing probe report, and its unit waits at most ten
seconds for readiness. Readiness is an instant check; it cannot guarantee the
receiver survives until the phone's first keyframe. No keyframe recovery command
has been added.

Export a complete source/configuration bundle from the exact pinned checkout:

```sh
node patch/package.js /path/to/stock/carplay --coding 7 \
  --upstream /path/to/idrive-apps-at-f726a238 \
  --stock-preload /actual/stock/preloaded-library.so \
  --out /new/bundle-directory
```

Supply the stock service's actual colon-separated `LD_PRELOAD` paths; `-`
means explicitly none. Nothing guesses or drops the stock preload. The exporter
uses `git archive` at the locked commit, includes complete component sources,
applies documented local changes, and writes the plan, decoder configuration,
service templates and build/arming tools. It never builds, installs, starts
Docker, connects to a vehicle or restarts services. An interrupted export keeps
an `INCOMPLETE` marker. Existing output directories are refused.

`sh build.sh` is a later build-host step using upstream Docker toolchains. It
builds the decoder, renderer and startup library and seals target artifacts.
The generated README explains the future bench integration. The explicit
[installer/remover](DEPLOYMENT.md) installs a complete standalone bundle disabled,
including its renderer and socket/configuration. It refuses to overwrite a shared
renderer installation; exactly one renderer may own its participant.
The decoder unit conflicts with upstream WOC. The CarPlay drop-in preserves
stock ExecStart and failure/restart policy; it only adds the reviewed preload
environment and decoder ordering.

`arm.js` is Linux-only as a CLI and starts no process. It verifies the actual
reference SHA-256 and sealed artifacts, takes the explicit CarPlay uid/gid,
and creates a 0600 ticket without overwriting an existing one. The preload
checks the in-memory build-id and all plan regions; it does not calculate the
full file SHA-256 itself. Removing a ticket disarms future starts but does not
undo a process already patched. Read the bundle README before a future trial.

## Current experiment: stock transport

`experiment` creates a **variant-only** plan: the converter's raw variant 7
entry points at its existing raw variant 9 case (internal value 0). This is a
hypothesis for the IC_HIGH path, not a complete activation recipe. The AVB
sink, stream lifecycle, geometry, map URL, ShowUI and FPS remain stock. It may
need a new connection or initialization path; applying bytes after a converter
has run does not re-execute it or change cached state.

The locator checks the executable switch instructions, all twelve table
entries and their output assignments, and a reference to the exact converter
diagnostic. Addresses are resolved through ELF load segments. Multiple matching
converters or unexpected bytes refuse planning. No per-build offsets are used.
The code shape was independently confirmed in the local 030_016_002 and
036_010_004 executables. 001_034_044 is unresolved. A patched converter must be
verified/reverted using its saved plan, not replanned as an original.

```sh
node patch/cli.js probe /path/to/stock/carplay
node patch/cli.js experiment /path/to/stock/carplay --out native-plan.json
node patch/cli.js overlay /path/to/stock/carplay --plan native-plan.json --out carplay.preview
node patch/cli.js verify carplay.preview --plan native-plan.json
node patch/cli.js revert carplay.preview --plan native-plan.json --out carplay.restored
```

All output files are created exclusively. Existing files and links are refused.
A failed output write can leave an incomplete new file. Plans have equal-length
stock/replacement bytes, nonoverlapping ranges and a matching build-id when
one is declared. Build-id is identity metadata, not a full-file integrity hash.
Generic offline plans without a build-id do not establish target compatibility.

`verify` exits 0 for patched, 10 original, 11 partial, 12 unknown. Errors exit 1.
Overlay/revert validate every region before constructing a new image and verify
the result. They accept mixed original/patched regions but refuse unknown bytes.

## Explicit Linux memory helper (experimental)

`patch/live.js` validates a saved plan against a stock x86-64 ELF, requires its
build-id and file-backed edit ranges, and sends a bounded binary request to the
helper without invoking a shell. The helper is an explicit command, not an
installer, service, startup preload library or automatic restart mechanism.

Build on Linux with `make patch-helper` using a toolchain compatible with the
target's libc/libstdc++. macOS builds only the request parser and a platform
refusal; they cannot validate the Linux implementation.

For a future isolated Linux bench, with an explicitly chosen PID:

```sh
node patch/cli.js memory-verify /usr/bin/carplay --pid PID --plan native-plan.json --helper ./build/carplay-memory
node patch/cli.js memory-overlay /usr/bin/carplay --pid PID --plan native-plan.json --helper ./build/carplay-memory
node patch/cli.js memory-revert /usr/bin/carplay --pid PID --plan native-plan.json --helper ./build/carplay-memory
```

The reference must be the same executable inode as `/proc/PID/exe`, containing
stock bytes; a copied reference file is deliberately refused. The helper
compares the complete reference with the validated input snapshot, seizes and
interrupts every thread, checks executable identity again, and maps each file
offset to exactly one readable private executable-file mapping. No guessed
load base or writable disk image is used. Linux ptrace permissions are needed;
the helper does not elevate privileges.

All regions must match stock or replacement before writes start. Successful
writes are read back. An ordinary write/readback failure restores the actual
pre-transaction bytes, including a partial write and mixed starting states.
If rollback fails, the helper requests a group stop before detaching and reports
manual recovery required. SIGINT, SIGTERM, SIGHUP and SIGPIPE are deferred while
the target is attached. SIGKILL, helper/kernel failure and external debuggers
are outside this recovery guarantee. Thread interruption currently has no
wall-clock deadline. Even `memory-verify` briefly suspends the target, so it is
not a passive telemetry operation. Stock watchdog tolerance is unmeasured.

Do not infer runtime readiness from host tests: ptrace attachment, thread-group
stops, live mappings, permissions, watchdog behavior and resumption still need
Linux bench validation. Nothing in this repository automatically launches a
bench, connects to a vehicle, changes coding or installs these commands.

## Legacy capture plan

`plan --sink URL` retains the earlier full capture-pipeline plan interface.
It still refuses until `selfstart` and `resolution` are independently resolved.
The sink locator reads the complete NUL-terminated URL, including the longer
query tail in 036. 001 lacks the matching URL. Its absence is not evidence that
all alternate-display functionality is absent. `mapurl`, `showui` and `fps`
remain unresolved in that legacy interface; use `activation` for the complete
profile implemented with the attributed locator. Only panel `high` is implemented.

These edits are not mandatory for the native-display experiment. In particular,
redirecting the stock sink is not a prerequisite for native presentation.
See [the research direction](../docs/CARPLAY-NATIVE.md) for what each future
experiment needs to establish before expanding its patch set.

## Offline validation

```sh
make patch-test
CARPLAY_BINARIES=/path/to/three-known-builds make patch-test
```

The real-binary directory must contain exactly the expected builds as
`001_034_044/carplay`, `030_016_002/carplay`, `036_010_004/carplay`. An unset
variable reports a skip; missing, additional unknown or duplicate build IDs
fail. Binaries are private inputs and are not committed. Tests check variant
round trips on both supported samples and refusal on 001, synthetic ELF address
translations, damaged/ambiguous converter candidates, CLI output protection,
request validation and transactional rollback with injected memory failures.
They do not emulate BMW's stream negotiation or display controller.

The complete activation adapter reuses the upstream locator, x86 helpers,
synthetic fixture and preload library under GPL-3.0-or-later. Original notices,
license, pinned revision and original/local hashes are in
[third_party/idrive-apps](../third_party/idrive-apps/README.md). No clean-room
claim is made. The independent variant-only locator is retained separately.

Host verification includes the actual C preload parser (without the loader),
ticket persistence/refusals and the transaction core. Target Linux loading,
libc/ABI linkage, decoder/renderer integration, native guidance and visible
frames remain unvalidated. macOS cannot compile the upstream map-feed test's
Linux-specific accept4/SOCK_NONBLOCK calls. No bench was started.

Native guidance research includes opt-in `--backport on-ramp-036` for the exact
inspected 030 image. It connects the 036 on-ramp angle and driving-side
classification rule to the existing loader. The earlier `on-ramp-defaults`
option remains limited to fallback ordering. Neither ports application lifecycle. See [backport scope, evidence and tests](backports/README.md).


### Optional Dashboard control service

`patch/control/` now supplies the Unix-socket controller, persistent desired
state, read-only memory observation and boot-attempt suspension. The source
export includes its scripts and systemd template. This is separate from manual
`arm.js`: with managed mode enabled, the controller creates a one-use ticket
at most once per head-unit boot after bundle verification. No service is
installed or started by the source exporter. See [control setup and limits](control/README.md).
