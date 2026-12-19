# Native guidance backports

## Connected activation-plan option: on-ramp-036

`--backport on-ramp-036` now exports the complete inspected **on-ramp
classification rule**, including the exit angle, through the existing startup
loader. It does not port the entire 036 navigation subsystem. This is opt-in,
restricted to the same exact stock 030 ELF identified below. It replaces the
older `on-ramp-defaults` option for experiments needing angle classification;
the two options cannot be combined.

```
node patch/cli.js activation /path/to/030/carplay --coding 7 --backport on-ramp-036 --out new-plan.json
```

The emitter in `on_ramp.js` writes five fixed-length regions (112, 48, 32, 18,
18 bytes), all in the existing converter. It allocates no trampoline and calls
no new function. It uses the original global mode flag at `0x556b60`, the
maneuver in RBX, signed angle at `+0xc0` and presence at `+0xc2`, and driving
side at `+0x98` with presence at `+0x9c`. The old diagnostic formatter also
checks presence at `+2` and loads a signed word, confirming this optional field
layout in 030 rather than borrowing it solely from 036.

The original shared block also served switch cases 8 and 51. Their decisions
are preserved in replacement entries, including mode-dependent defaults and
unknown-side rejection. Successful paths put the branch enum in EDX and rejoin
`0x1d9787`, which restores original arguments and calls the original 030 branch
constructor. Invalid input sets EBP to zero and rejoins the existing epilogue.
RBX and R12–R15, the stack frame, exception-unwind layout and output-object
ownership are preserved. No new object layout is created.

There is one deliberate diagnostic difference: the small replacements do not
call the original logging helper for missing/invalid side values, and do not
add the 036 invalid-angle log. Classification and return decisions are tested;
log-message parity is not claimed. The broader meaning of the native mode flag
and the rendered output still require target observation.

The startup plan additionally guards the converter entry, return sequence,
branch-constructor continuation and all 54 switch table entries. It contains
16 edits and 6 unchanged guards for the renderer profile, within existing
loader limits. The source bundle records the selected backport in its manifest.
The ordinary activation profile still exports no backport.

### Verification

* `make patch-test` with the known 030 and 036 image environment variables:
  exact identity, switch entries, CLI selection, loader export equivalence,
  refusal of prior patches/unknown images and full rollback.
* `make backport-machine-test BACKPORT_ARCH="-arch x86_64"` on Apple Silicon
  (omit the architecture argument on an x86-64 build host): executes **only our
  generated instructions**, synthetic maneuver buffers and our own return
  stubs. It checks 4,718,592 combinations of signed angle, presence, side, mode
  and all three switch entries against the independently tested scalar rule.
  It also checks the registers needed by the original continuation.
* The separate C policy test covers all 65,536 int16 bit patterns against the
  unsigned compare logic observed in 036.

These host tests do not execute the BMW program, start a bench, or validate
loader execution on the target. Installation and rendering remain untested.

## Earlier limited option: on-ramp-defaults

`--backport on-ramp-defaults` is supported by `patch/cli.js activation` and
`patch/package.js`. It is opt-in. It adds two byte edits to the existing
startup-only activation plan; all its identity checks, one-use arming and
rollback rules still apply. The image must be the exact stock 030_016_002 ELF
with SHA-256 `ddb33e33161387c6479c391684b3d019b0de54ecfcee8d6877eca94aa62f3e50`.
036, modified 030 and unknown images are refused. No firmware is distributed.

Example to generate a reviewable plan, without applying it:

```
node patch/cli.js activation /path/to/030/carplay --coding 7 --backport on-ramp-defaults --out new-plan.json
```

Scope is deliberately narrow: switch case 9 (Cinemo on-ramp), native global
mode flag zero, default fork direction based on driving side. 030 supplies
FORK_RIGHT (10) for side 0/absent and FORK_LEFT (9) for side 1. 036 supplies
FORK_LEFT (9) and FORK_RIGHT (10), respectively. This option adopts the latter
ordering. The other native mode's HIGHWAY_IN_RIGHT/LEFT values are unchanged.

**This is not the complete 036 on-ramp implementation.** 030 still ignores the
exit angle in this path after this edit. Therefore nonzero exit-angle cases do
not necessarily match 036. The flag's wider configuration meaning and actual
rendered result have not been established. This is an experimental behavioral
change, not a demonstrated vehicle bug fix or a default recommendation.

Offline tests verify exact original/patched bytes, combined activation plan,
preload export, full-image identity refusal and byte-for-byte rollback. No
process, target binary or vehicle was executed. Generating a valid plan does
not establish ABI or live rendering compatibility.

## Source implementation: on_ramp.h

The scalar rule mirrors the inspected 036 branch logic for this case:

* In fork mode, angles +1..+180 choose FORK_RIGHT; -180..-1 choose FORK_LEFT.
* Other nonzero signed angles reject conversion.
* Missing or zero angle uses the driving-side fallback described above.
* Missing driving side uses the first/default value, as the native helper does;
  unknown present side values reject conversion.
* The other mode ignores the angle and keeps the existing HIGHWAY_IN mapping.
* Unknown mode is unresolved in our adapter; callers must not guess it.

The header does not access native objects. It serves as the scalar reference
for the connected machine-code implementation above. It is not itself loaded
as a callback. The exhaustive host test compares all 65536 signed input patterns
against an independent transcription of the inspected unsigned assembly
comparisons, plus fallback and mode isolation tests.

## Disassembly evidence

Addresses below are ELF virtual addresses for the pinned files, not reusable
runtime pointers. The 036 ELF SHA-256 is
`1df38d199a6521aa5bfd0fef313ea4cbfb78caa6b753a5cad8a8df0bf04bde5a`.
Use `objdump -d --no-show-raw-insn` on local copies to reproduce the inspection.

* 030 converter switch: `0x1d9620`, table `0x29bd54`, index 9 -> `0x1d9840`.
* 030 zero-flag fallback `0x1d9a18`: `movl $10,0x1c(%rsp)`,
  `movl $9,%eax`; then shared helper setup at `0x1d9865`.
  The edits change immediate bytes at `0x1d9a1c` and `0x1d9a21` only.
* 036 case entry `0x3a0120`: checks native mode, optional angle at `+0xc0`
  with presence at `+0xc2`; absent/zero goes to `0x3a014c` with 9,10.
* 036 angle check `0x3a0388`: unsigned `(uint16(angle)-1) <= 0xb3` and
  `uint16(angle) >= 0xff4c`, then zero test; otherwise error/false path.
  Positive path `0x3a04cd` supplies 10; negative `0x3a04ed` supplies 9.
* Both adaptation helpers select the first argument for side 0, second for
  side 1. The 036 helper at `0x399bd0` also supplies the first on absence and
  returns success after logging; unknown present values return false.
* 030 diagnostic printer `0x202626` passes maneuver `+0xc0` to its optional
  exit-angle formatter. This supports field presence in 030, but is not by
  itself sufficient validation of a runtime detour.

## Not ported: third-party application lifecycle

036 `checkAndProcessThirdPartyApps` at `0x376db0` uses additional state at
service `+0x7a`, update fields `+0x118/+0x120/+0x138/+0x140/+0x141`, and a helper
at `0x3975b0` whose predicate has not yet been established. `resetThirdPartyApp`
at `0x3764f0` clears the state and calls the new state setter `0x375550` with
INACTIVE and an extra boolean. Its activation path sets ACTIVE similarly.

030's state-setter signature differs, and substituting `stopGuidance2Async`
for the old call is not a compatible backport. The required per-instance state,
update semantics, callers, teardown and old service ABI remain to be mapped.
No lifecycle modification is included in the exported patch.
