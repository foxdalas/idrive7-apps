'use strict';

// Tests for the CarPlay cluster-activation patcher. No vehicle, no real binary:
// the engine is exercised on the synthetic fixture, and the content locator is
// checked for what it can and cannot resolve without the target.

var assert = require('assert');
var locate = require('../patch/locate.js');
var plan = require('../patch/plan.js');
var apply = require('../patch/apply.js');
var fixture = require('../patch/fixtures/build.js');

function run() {
  var fx = fixture.build();
  var image = fx.image;

  // 1. The engine round-trips a full plan assembled from the fixture's sites.
  var full = plan.assemble(fx.edits, { buildId: fx.buildId, panel: 'high' });
  assert.strictEqual(plan.verify(image, full), 'original', 'fixture starts stock');
  var patched = apply.overlay(image, full);
  assert.strictEqual(plan.verify(patched, full), 'patched', 'overlay patches every edit');
  assert(!patched.equals(image), 'patched bytes differ');
  var back = apply.revert(patched, full);
  assert(back.equals(image), 'revert restores the original image exactly');

  // 2. Idempotence: overlay twice, revert twice.
  assert(apply.overlay(patched, full).equals(patched), 'overlay is idempotent');
  assert(apply.revert(image, full).equals(image), 'revert is idempotent');

  // 3. Inputs are not mutated.
  var snapshot = Buffer.from(image);
  apply.overlay(image, full);
  assert(image.equals(snapshot), 'overlay does not mutate its input');

  // 4. A half-written region aborts the whole operation.
  var corrupt = Buffer.from(image);
  corrupt[0x200] = 0x00; // damage the sink slot's first byte
  assert.throws(function () { apply.overlay(corrupt, full); }, /neither stock nor patched/,
    'a damaged region refuses to patch');

  // 5. verify reports a partial state.
  var half = apply.overlay(image, plan.assemble([fx.edits[0]], {}));
  assert.strictEqual(plan.verify(half, full), 'partial', 'one edit applied reads as partial');

  // 6. Overlapping edits are rejected at assembly.
  assert.throws(function () {
    plan.assemble([{ name: 'a', offset: 0, from: '0000', to: '1111' },
                   { name: 'b', offset: 1, from: '0000', to: '1111' }], {});
  }, /overlap/, 'overlapping edits are refused');

  // 7. The content locator finds the sink site and reads the build-id.
  var loc = locate.locate(image);
  assert.strictEqual(loc.buildId, fx.buildId, 'build-id read from the note');
  assert(loc.edits.sink.ok && loc.edits.sink.offset === 0x200, 'sink located by content');

  // 8. Code-pattern sites honestly refuse without the target.
  ['variant', 'selfstart', 'resolution', 'mapurl', 'fps'].forEach(function (name) {
    assert(!loc.edits[name].ok && loc.edits[name].reason, name + ' refuses with a reason');
  });

  // 9. fromLocate builds the sink edit and refuses a longer URL.
  var sinkOnly = { buildId: fx.buildId, edits: { sink: loc.edits.sink,
    variant: { ok: true }, selfstart: { ok: true }, resolution: { ok: true },
    mapurl: { ok: false, reason: 'x' }, showui: { ok: false, reason: 'x' }, fps: { ok: false, reason: 'x' } } };
  assert.throws(function () {
    plan.fromLocate(image, sinkOnly, { sink: 'udp://127.0.0.1:5959' });
  }, /lacks explicit/, 'resolved flags alone cannot silently omit required edits');
  assert.throws(function () {
    plan.stringEdit('sink', { offset: 0x200, len: 8, stock: Buffer.alloc(8) }, 'way-too-long-url');
  }, /slot holds/, 'a URL longer than its slot is refused');

  // 10. On a real binary today, a full plan refuses: required code edits missing.
  assert.throws(function () { plan.fromLocate(image, loc, { sink: 'udp://127.0.0.1:5959' }); },
    /unresolved required edits/, 'no guessed plan without the target binary');

  console.log('CarPlay activation patcher: plan, overlay, revert, verify, locate and refusals passed');
}

run();
