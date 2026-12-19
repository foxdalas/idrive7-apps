# Comparison with Waze on Cluster

Read-only comparison against upstream `f726a238ff0fd5933f6be4c9b9d73b533b4a7c73`.
No claim is made that our version works better on a vehicle: our target loader
and rendering have not been validated there.

| Area | Our concrete difference | Evidence / limitation |
| --- | --- | --- |
| Native on-ramp classification | Opt-in 036 rule backported into exact 030 | Additional function absent from the inspected upstream patcher; generated code tested, vehicle output unverified |
| Native metadata inspection | Typed OAP conclusiveDart, 31 symbolic geometry values, combined/restriction fields | Diagnostic app integration, not a new fully featured cluster card |
| Observation tracking | Separate read/change times; conservative withdrawal after gaps/context changes | Can suppress valid unchanged guidance; does not prove source freshness |
| Replay | 256-event normalized capture and exact replay through the same state machine | Useful research reproducibility; manual export API, no export button |
| Native BMW guidance | Our profile keeps it and disables the replacement card/hooks | Configuration choice; upstream already offers corresponding settings |
| Safe area | 504×368 rather than map-alone's 8×368 | Not a proven improvement. Upstream deliberately uses the narrow area to center different apps' position arrows |
| Control/recovery | 0.1.10 on/off client and small boot-based controller | Implemented and offline-tested; less comprehensive and unvalidated on target |

AVB, map-only, free-drive, 30 FPS, memory-only patching and hardware decode are
not our inventions. The current pipeline reuses upstream's decoder/renderer.

Our 0.1.12 adds an explicit standalone installer/remover, native decoder status
and enables native guidance observation to yield to BMW routes. It still has no
shared-renderer migration or automatic service restart workflow.

Upstream remains broader as a product: integrated installation/updates, guarded restart and
boot recovery, Android Auto, HUD, driver profiles, map placement, logs export,
and its own maneuver card with queue and ETA/native-event fallback. Our complete
activation supports only the inspected 030/coding-7/high profile. The new
controller does not close that compatibility or deployment gap.

Our present value is targeted native backports and instrumentation for testing
native metadata. Better stability, centering and visual guidance remain questions
for target validation, not established advantages.

References: [our backport](../patch/backports/README.md),
[our observation model](../apps/foxdalas_dashboard/src/maneuver_session.js),
[our control scope](../patch/control/README.md),
[upstream pipeline and UI](https://github.com/robertnisipeanu/idrive-apps/blob/f726a238ff0fd5933f6be4c9b9d73b533b4a7c73/native/waze-on-cluster/README.md),
[upstream safe-area rationale](https://github.com/robertnisipeanu/idrive-apps/blob/f726a238ff0fd5933f6be4c9b9d73b533b4a7c73/native/waze-on-cluster/patch/safe_area.js).
