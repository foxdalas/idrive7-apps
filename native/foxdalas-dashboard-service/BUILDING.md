# Dashboard native component 0.1.15

The Store installs this tool automatically as a Dashboard dependency. It uses
Store's shared `cluster-render >= 0.9.2`; it does not install another renderer.
The decoder and preload are GPL-3.0-or-later. `template/LICENSE` contains the
license; `native-sources.tar.gz` contains their complete corresponding source,
including local decoder telemetry and one-use-ticket changes, upstream notices,
fonts, shared kit, ABI stubs and Docker build recipe. No BMW firmware or SDK is
included. Upstream revision: f726a238ff0fd5933f6be4c9b9d73b533b4a7c73.

To rebuild the native binaries on a computer with Docker:

```
tar -xzf native-sources.tar.gz
make -C source/native/cluster-render target
make -C source/native/waze-on-cluster target
```

The relevant outputs are `source/native/waze-on-cluster/build/target/`:
`waze-on-cluster` and `libwocpatch.so` (packaged as `libcarplay-research.so`).
The build uses Linux amd64 Ubuntu 18.04, GCC 7.5 and glibc 2.27 and checks
imports against the supplied ABI descriptions. It does not execute BMW code.

Store packaging sources and tests are in `patch/store/` of this repository.
`patch/package.js` exports the reviewed plan from the private stock reference;
`patch/store/package.js SEALED_BUNDLE NEW_OUTPUT VERSION SOURCE_ARCHIVE` builds
this prebuilt tool directory. The catalogue adds it as an app dependency.
The Store, not the app, installs its units and CarPlay drop-in as root.

The reference plan currently supports only the exact reviewed 030_016_002
CarPlay executable and the high cluster profile. Other firmware is refused.
At installation, the hook reads the actual CarPlay process uid/gid and stock
preload and the existing tm_oap_app group. It leaves the patch disabled.
All OAP apps belonging to that group can access the control socket.

Restart the head unit after installation, then use Dashboard's Enable patch
and restart again when requested. Disabled boot preparation leaves CarPlay's
original preload list intact and does not load the Dashboard library. A patch
is never applied to a running CarPlay process by the installer.

Before replacing or removing this native tool, disable the patch and restart
the head unit. Removal refuses while its loader is mapped, then stops only
Dashboard's own services. The shared renderer is left installed. App removal
alone does not remove Store dependencies; remove Dashboard service separately
when no longer needed. Re-installing the same payload preserves its state;
a new native version starts disabled. A standalone /var/opt/carplay-research
installation or upstream WOC needs explicit migration; it is not overwritten.

Build, packaging and fixture tests are not vehicle validation. No target
installation or successful map presentation is claimed by this package.
