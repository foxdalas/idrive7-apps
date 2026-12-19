'use strict';

// Tests for the ELF64 reader and the ELF-aware content locator, on the
// synthetic ELF fixture. No real binary is involved.

var assert = require('assert');
var elf = require('../patch/elf.js');
var locate = require('../patch/locate.js');
var build = require('../patch/fixtures/elf_build.js').build;

function run() {
  var fx = build();
  var e = elf.parse(fx.image);

  // 1. Segments and address mapping (file offset != virtual address).
  assert.strictEqual(e.loads.length, 2, 'two PT_LOAD segments');
  assert.strictEqual(e.vaddrOf(fx.code.offset), fx.code.vaddr, 'code offset -> vaddr');
  assert.strictEqual(e.vaddrOf(fx.data.offset), fx.data.vaddr, 'data offset -> vaddr');
  assert.strictEqual(e.offsetOf(fx.data.vaddr), fx.data.offset, 'data vaddr -> offset round-trip');
  assert.notStrictEqual(fx.code.offset, fx.code.vaddr, 'the fixture uses a non-identity mapping');

  // 2. Executable vs writable segments.
  assert(e.isExec(fx.code.offset), 'code segment is executable');
  assert(!e.isExec(fx.data.offset), 'data segment is not executable');

  // 3. An offset outside any loaded segment maps to null.
  assert.strictEqual(e.vaddrOf(0), null, 'the ELF header is not in a PT_LOAD');

  // 4. The GNU build-id comes from the note.
  assert.strictEqual(e.buildId(), fx.buildId, 'build-id from the PT_NOTE');

  // 5. The locator resolves sink with a virtual address and marks the ELF.
  var loc = locate.locate(fx.image);
  assert.strictEqual(loc.elf, true, 'image recognised as ELF');
  assert.strictEqual(loc.buildId, fx.buildId, 'locator reports the ELF build-id');
  assert(loc.edits.sink.ok, 'sink located');
  assert.strictEqual(loc.edits.sink.offset, fx.sink.offset, 'sink file offset');
  assert.strictEqual(loc.edits.sink.vaddr, fx.sink.vaddr, 'sink virtual address');

  // 6. Malformed ELFs are rejected rather than read out of range.
  assert.throws(function () { elf.parse(Buffer.alloc(8)); }, /too short/);
  assert.throws(function () { elf.parse(Buffer.concat([Buffer.from('7f454c00', 'hex'), Buffer.alloc(60)])); }, /bad magic/);
  var notX86 = Buffer.from(fx.image); notX86.writeUInt16LE(0x28, 18); // EM_ARM
  assert.throws(function () { elf.parse(notX86); }, /not x86-64/);
  var badPh = Buffer.from(fx.image); badPh.writeUInt16LE(9999, 56); // absurd e_phnum
  assert.throws(function () { elf.parse(badPh); }, /out of range/);

  // 7. A non-ELF buffer falls back to the flat build-id scan without throwing.
  var flat = require('../patch/fixtures/build.js').build();
  var flatLoc = locate.locate(flat.image);
  assert.strictEqual(flatLoc.elf, false, 'flat fixture is not an ELF');
  assert.strictEqual(flatLoc.buildId, flat.buildId, 'flat build-id via fallback scan');
  assert(flatLoc.edits.sink.ok && flatLoc.edits.sink.vaddr === undefined, 'no vaddr without an ELF');

  console.log('ELF reader, address mapping, build-id and ELF-aware locator passed');
}

run();
