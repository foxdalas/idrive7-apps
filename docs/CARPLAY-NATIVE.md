# Native CarPlay display research

The memory loader should enable the instrument-cluster CarPlay screen and let
us improve CarPlay behavior through narrowly scoped, reversible experiments.
The desired direction is the stock transport, display ownership, geometry and
guidance path. A separate decoder/renderer is a fallback to investigate, not an
assumed requirement. A successful byte replacement is distinct from a visible
second screen.

## Reference and limits

Reviewed the local upstream checkout
[robertnisipeanu/idrive-apps at f726a238](https://github.com/robertnisipeanu/idrive-apps/tree/f726a238ff0fd5933f6be4c9b9d73b533b4a7c73).
Its [pipeline](https://github.com/robertnisipeanu/idrive-apps/blob/f726a238ff0fd5933f6be4c9b9d73b533b4a7c73/native/waze-on-cluster/README.md)
retains AVB and adds a receiver, hardware decode and cluster-render. Therefore
“replace its UDP redirection with AVB” would misdescribe this revision. Its
[patch description](https://github.com/robertnisipeanu/idrive-apps/blob/f726a238ff0fd5933f6be4c9b9d73b533b4a7c73/native/waze-on-cluster/patch/PATCH.md)
also documents startup memory patching and recovery. Our explicit PID helper
does not yet replace those startup/recovery facilities.

Its safe-area source uses an 8-pixel-wide map-only safe rectangle to align
phone-app position arrows; the full-page path uses a wider rectangle. That is
an app-layout workaround, not a physical safe-area measurement. Its renderer
can hide BMW's guidance panel and draw a replacement card. For this research,
retain the native cue and independently determine which producer owns it.
These are architectural tradeoffs observed in the reference, not claims that
our untested alternative already fixes its behavior.

## Experiments

| Question | Minimal intervention | Evidence needed |
| --- | --- | --- |
| Can variant 7 use the supported alternate-display path? | Confirmed variant converter edit only; preserve AVB and geometry | Alternate display identity, phone negotiation, stream and native visibility observed separately |
| Why does a negotiated screen not start or remain visible? | Trace requestStream and native display grant/lifecycle before redirecting any call | Call order, receiver readiness, ownership and recovery; verify any proposed self-start against stock native behavior |
| Can the map remain without a route? | Compare native lifecycle and selected map URL with an unchanged transport | Route ended versus screen withdrawn; native navigation takeover, disconnect and reconnect |
| Can geometry be correct without forcing app layout? | Use observed frame/view/safe rectangles for the actual cluster | Encoded frame, visible crop and UIKit safe area independently measured across apps and cluster views |
| Can stock guidance coexist with map-only content? | Keep native guidance ownership; change phone content selection only if confirmed | No duplicate turn, no stale cue, correct distance/lanes and takeover behavior |
| Is a custom renderer necessary? | First retain stock AVB receiver and presentation | If unavailable, identify the specific missing capability before adding a decoder or DCSM participant |

The [native guidance comparison](NATIVE-GUIDANCE.md) records the current static
observations. Offline rendering does not establish that MGU will request or
retain the same stream. A coding converter patch does not
establish that variant 7 has variant 9's renderer, hardware or geometry.

## Implemented boundary

`activation` assembles the full startup profile for the 030 reference: variant,
self-start, geometry, initial map URL, ShowUI and 30 FPS. A SHA-256 binds it to
the reference image. The loader and source bundle reuse attributed upstream
code; see [patch/README.md](../patch/README.md). 036 full activation is explicitly
refused because its lifecycle and geometry implementation differs. The existing
variant-only experiment still resolves on 030/036.

Renderer presentation retains stock AVB, uses the pinned upstream receiver,
hardware decoder and cluster-render, leaves BMW guidance visible and disables
the custom card. Its reference safe rectangle has meaningful width rather than
forcing all phone apps into an 8-pixel strip. This is an implementation choice
awaiting physical validation, not a proven correction for every app.

Stock presentation keeps the stock geometry and omits the external decoder.
It remains an alternative to test. No evidence yet demonstrates a usable native
renderer path on variant 7. Both profiles currently inherit the forced self-start
call and its exception risk; replacing that with correct native lifecycle
negotiation remains research.

Startup applies before static initialization. A one-use persistent ticket
limits application to one explicitly armed attempt, including across a crash
and reboot. Renderer activation also checks receiver identity and AVB readiness.
These checks do not replace vehicle testing or implement keyframe recovery.

Offline verification passes for the complete 030 plan, mapped synthetic builds,
mutated/relocated refusal cases, exact preload/offline equivalence, the actual C
plan parser and ticket state. The Linux preload library and presentation pipeline
have not been built with the target toolchain or run on a bench here. No bench
was started. See [the feature roadmap](CARPLAY-FEATURES.md).
