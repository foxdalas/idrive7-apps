'use strict';

// Regression lock for the real CarPlay binaries. These are BMW proprietary and
// are never committed; the test reads them from $CARPLAY_BINARIES (a directory
// with 001_034_044/, 030_016_002/, 036_010_004/ subfolders, each holding a
// `carplay` file). Values here were read from the user's own verified binaries.
//
// Coverage is reported honestly:
//   - env unset        -> skip (exit 0)
//   - env set, missing  -> error (exit 1): a misconfiguration, not a pass
//   - env set, present  -> every expected build must be found and check out;
//                          a partial run (some builds missing) fails, so a
//                          green run means full coverage, never a lucky single.

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var elf = require('../patch/elf.js');
var locate = require('../patch/locate.js');

var root = process.env.CARPLAY_BINARIES;
if (!root) {
  console.log('real binaries: skipped (CARPLAY_BINARIES not set)');
  process.exit(0);
}
if (!fs.existsSync(root)) {
  console.error('error: CARPLAY_BINARIES points at a missing path: ' + root);
  process.exit(1);
}

// Identified by GNU build-id, so a moved or renamed folder cannot mislead.
var EXPECT = {
  'db37da27490655932bfde4b9cb0de0ce623daa64': { build: '001_034_044', sink: false },
  '5de62156575d737391ea42254e778a97dbbb51f8': { build: '030_016_002', sink: true, len: 59, vaddr: 0x2a20b0 },
  'b5e23a5ae24bc38ff295a5c7c56b20bf932c13d5': { build: '036_010_004', sink: true, len: 94, tail: '&packet_burst=' }
};
var ANCHOR = 'avb://media_transport.avb_streaming.15?mime_type=video/H264';

var found = {};
fs.readdirSync(root).forEach(function (name) {
  var file = path.join(root, name, 'carplay');
  if (!fs.existsSync(file)) return;
  var image = fs.readFileSync(file);
  var e = elf.parse(image);                 // throws if not a clean x86-64 ELF
  assert.strictEqual(e.loads.length, 2, name + ': two PT_LOAD segments');
  var loc = locate.locate(image);
  assert.strictEqual(loc.elf, true, name + ': recognised as ELF');
  var want = EXPECT[loc.buildId];
  assert(want, name + ': unexpected build-id ' + loc.buildId);
  assert(!found[loc.buildId], 'build-id ' + loc.buildId + ' seen twice');
  found[loc.buildId] = true;

  var variant = loc.edits.variant;
  if (want.build === '001_034_044') assert(!variant.ok, '001 variant is unresolved');
  else {
    assert(variant.ok, want.build + ': variant converter resolved');
    var plans = require('../patch/plan'), apply = require('../patch/apply');
    var experiment = plans.nativeExperiment(image, loc);
    var patched = apply.overlay(image, experiment);
    assert(apply.revert(patched, experiment).equals(image), want.build + ': variant round trip');
    assert.strictEqual(experiment.edits.length, 1, 'stock transport experiment has only one edit');
  }
  var s = loc.edits.sink;
  if (!want.sink) {
    assert(!s.ok, want.build + ': the sink URL string is absent in this build');
  } else {
    assert(s.ok, want.build + ': sink must resolve');
    assert.strictEqual(s.len, want.len, want.build + ': sink slot length');
    assert.strictEqual(typeof s.vaddr, 'number', want.build + ': sink has a virtual address');
    assert.strictEqual(s.stock.toString('latin1').indexOf(ANCHOR), 0, want.build + ': sink starts with the anchor');
    if (want.vaddr) assert.strictEqual(s.vaddr, want.vaddr, want.build + ': sink virtual address');
    if (want.tail) assert(s.stock.toString('latin1').indexOf(want.tail) > 0, want.build + ': query tail overwritten whole');
    // The slot really ends at a NUL, so a redirect cannot leave a dangling suffix.
    assert.strictEqual(image[s.offset + s.len], 0, want.build + ': slot is NUL-terminated');
  }
});

var expected = Object.keys(EXPECT);
var missing = expected.filter(function (id) { return !found[id]; });
if (missing.length) {
  console.error('error: partial coverage, ' + (expected.length - missing.length) + '/' + expected.length +
    ' builds; missing: ' + missing.map(function (id) { return EXPECT[id].build; }).join(', '));
  process.exit(1);
}
console.log('real binaries: full coverage, all ' + expected.length + ' builds verified');
