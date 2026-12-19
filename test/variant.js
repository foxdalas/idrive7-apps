'use strict';
var assert = require('assert');
var fixture = require('../patch/fixtures/elf_build');
var elf = require('../patch/elf');
var locate = require('../patch/locate');
var plan = require('../patch/plan');
var apply = require('../patch/apply');

function build(duplicate) {
  var b = fixture.build().image, e = elf.parse(b), table = 0x600, label = 0x680;
  Buffer.from('bool pmcommon::coding::codingToInternal(const CodingKOMBI_HUD::eKI_KOMBI_VARIANT&, pmcommon::coding::KombiVariant::Values&)\0').copy(b, label);
  [0x210].concat(duplicate ? [0x240] : []).forEach(function (at) {
    Buffer.from('803f0b777a0fb607488d1500000000486304824801d0ffe0', 'hex').copy(b, at);
    b.writeInt32LE(e.vaddrOf(table) - (e.vaddrOf(at) + 15), at + 11);
    var ref = at + 5 + 0x7a + 23;
    Buffer.from('488d0d', 'hex').copy(b, ref);
    b.writeInt32LE(e.vaddrOf(label) - (e.vaddrOf(ref) + 7), ref + 3);
  });
  [3,2,2,2,2,2,2,2,2,0,1,2].forEach(function (v, i) {
    var dest = 0x340 + v * 16;
    Buffer.from('c70600000000b801000000', 'hex').copy(b, dest);
    b.writeUInt32LE(v, dest + 2);
    b.writeInt32LE(e.vaddrOf(dest) - e.vaddrOf(table), table + i * 4);
  });
  return b;
}
var b = build(), loc = locate.locate(b), site = loc.edits.variant;
assert(site.ok); assert.strictEqual(site.offset, 0x61c);
assert.strictEqual(site.vaddr, elf.parse(b).vaddrOf(0x61c));
var p = plan.nativeExperiment(b, loc);
assert.deepStrictEqual(p.edits.map(function (e) { return e.name; }), ['variant']);
assert.strictEqual(p.transport, 'stock');
var changed = apply.overlay(b,p);
assert(apply.revert(changed,p).equals(b));
assert(!locate.locate(changed).edits.variant.ok, 'planning requires stock converter');
assert.throws(function () { plan.nativeExperiment(b,loc,{panel:'mid'}); }, /high/);
assert(!locate.locate(build(true)).edits.variant.ok, 'ambiguity refused');
[0x210,0x21f,0x680,0x340,0x624,0x61c].forEach(function (at) {
  var damaged=Buffer.from(b); damaged[at]^=0x40;
  assert(!locate.locate(damaged).edits.variant.ok, 'damaged candidate refused at '+at.toString(16));
});
var dataCode=Buffer.from(b); dataCode.writeUInt32LE(4,68);
assert(!locate.locate(dataCode).edits.variant.ok, 'non-executable candidate refused');
console.log('Variant: mapped addresses, exact semantics, diagnostic, ambiguity, refusals and round trip passed');
module.exports = { build: build };
