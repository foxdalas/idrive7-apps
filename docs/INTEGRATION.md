# Dashboard source consolidation

The `dashboard` working tree is now the source of the app and native patch work.
No merge of the unrelated Git histories was performed. The patch sources,
fixtures, dependencies and tests were copied from the research worktree, then
checked in this tree. Existing application and renderer files were preserved.

| Component | Location | Connection |
| --- | --- | --- |
| Dashboard 0.1.13 | apps/foxdalas_dashboard | Store app; route/lane capture, native video status and optional patch-control client |
| Native lanes and renderer bridge | app src/lanes.js and native_guidance.js | Typed lane reads and host-bound geometry/lane rendering; live association still required |
| Maneuvers, geometry, observation journal | app src/maneuvers.js and maneuver_session.js | Connected to app monitor and RHMI row |
| Native activation, loader, source exporter | patch/ | Separate startup experiment, not started by Dashboard |
| 036 on-ramp classification for exact 030 | patch/backports/ | Opt-in `--backport on-ramp-036` plan and loader export |
| Hook metadata model and replay | patch/metadata/, tools/metadata_replay.js | Offline model; no authenticated live receiver |
| Native fields and binary evidence | docs/MANEUVERS.md, NATIVE-GUIDANCE.md | Static evidence plus explicit live-validation limits |

## Offline checks

Use Node 8.16.2 on PATH and a host C/C++ compiler:

```
make test
make rhmi-test LOCAL_X_CALL_4_25_3_TGZ=/path/to/x_call@4.25.3.tgz
make backport-machine-test BACKPORT_ARCH="-arch x86_64"
```

The architecture flag is for Apple Silicon; omit it on an x86-64 build host.
The machine test executes our generated instructions and synthetic return stubs,
not the firmware executable. It requires an x86-64 execution environment.

`CARPLAY_ACTIVATION_BIN` selects the private stock 030 ELF for full-plan tests;
`CARPLAY_UNSUPPORTED_BIN` selects the private 036 ELF for refusal tests.
`CARPLAY_BINARIES` selects a directory containing exactly the three reference
build folders expected by `test/real_binaries.js`. Without those variables the
corresponding real-image checks explicitly report a skip. No target is started.

## Build outputs

MGU Store reads `mgu-repo.json` and the app's `mgu-app.json`. The source app
package includes maneuver and journal modules but does not include or launch
the native loader. Local linked-package validation uses `test/package.js` and
`test/linked_dashboard.js` with the compatible SDK/linker supplied separately.

The native source bundle is generated independently:

```
node patch/package.js /path/to/030/carplay --coding 7 \
  --backport on-ramp-036 --upstream /path/to/pinned/upstream \
  --stock-preload /actual/stock/preload.so --out /new/source-bundle
```

Use the actual stock preload list; `-` means explicitly none. The export only
writes a source/configuration bundle. Its `build.sh` requires a separate target
toolchain. The target library and runtime have not been built or validated here.
No Docker, SSH, service, bench or vehicle start is part of `make test`.

See [patch workflow](../patch/README.md) and [backport boundaries](../patch/backports/README.md)
for the exact supported image, startup-only application and one-use ticket.
Consolidation is source integration, not proof of working map/lanes in a car.

The optional [control service](../patch/control/README.md) adds persistent enable/disable and recovery. Its template and scripts are exported in the native source bundle. It must be separately configured and installed; the Store app package does not install a root service.

The source bundle now includes an explicit [installer/remover](../patch/DEPLOYMENT.md)
and matching native renderer artifacts after a target build. The native map path
already sends decoded frames to cluster-render; Dashboard receives bounded
process-checked telemetry, not a duplicate pixel stream.
