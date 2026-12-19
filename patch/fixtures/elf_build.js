'use strict';

// Build a small but valid x86-64 ELF64 that stands in for the CarPlay binary,
// so patch/elf.js and the content locator can be tested on a real container:
// an executable code segment and a writable data segment at virtual addresses
// that differ from their file offsets by different amounts, a GNU build-id note
// in a PT_NOTE segment, and the real stock strings placed in the data segment.
//
// The bytes are invented for the test. Real offsets, code shapes and the
// build-id come only from the car's own /usr/bin/carplay.

var locate = require('../locate.js');

function latin1(s) { return Buffer.from(s, 'latin1'); }

function writeU64(buf, at, value) {
  buf.writeUInt32LE(value >>> 0, at);
  buf.writeUInt32LE(Math.floor(value / 0x100000000), at + 4);
}

function phdr(buf, at, p) {
  buf.writeUInt32LE(p.type, at);
  buf.writeUInt32LE(p.flags, at + 4);
  writeU64(buf, at + 8, p.offset);
  writeU64(buf, at + 16, p.vaddr);
  writeU64(buf, at + 24, p.vaddr); // p_paddr
  writeU64(buf, at + 32, p.filesz);
  writeU64(buf, at + 40, p.memsz);
  writeU64(buf, at + 48, p.align);
}

function build() {
  var CODE_OFF = 0x200, CODE_VA = 0x402000, CODE_SZ = 0x200;
  var DATA_OFF = 0x400, DATA_VA = 0x605000, DATA_SZ = 0x400;
  var NOTE_OFF = 0x100, NOTE_VA = 0x600100;
  var image = Buffer.alloc(0x800, 0x00);

  // ELF header.
  Buffer.from('7f454c46', 'hex').copy(image, 0);
  image[4] = 2; // ELFCLASS64
  image[5] = 1; // ELFDATA2LSB
  image[6] = 1; // EV_CURRENT
  image.writeUInt16LE(2, 16);     // e_type ET_EXEC
  image.writeUInt16LE(0x3e, 18);  // e_machine x86-64
  image.writeUInt32LE(1, 20);     // e_version
  writeU64(image, 24, CODE_VA);   // e_entry
  writeU64(image, 32, 64);        // e_phoff
  writeU64(image, 40, 0);         // e_shoff
  image.writeUInt32LE(0, 48);     // e_flags
  image.writeUInt16LE(64, 52);    // e_ehsize
  image.writeUInt16LE(56, 54);    // e_phentsize
  image.writeUInt16LE(3, 56);     // e_phnum

  // GNU build-id note.
  var buildId = 'aa00bb11cc22dd33ee44ff5566778899aabbccdd';
  var note = Buffer.concat([
    Buffer.from([0x04, 0, 0, 0, 0x14, 0, 0, 0, 0x03, 0, 0, 0, 0x47, 0x4e, 0x55, 0x00]),
    Buffer.from(buildId, 'hex')
  ]);
  note.copy(image, NOTE_OFF);

  // Program headers.
  phdr(image, 64, { type: 1, flags: 5, offset: CODE_OFF, vaddr: CODE_VA, filesz: CODE_SZ, memsz: CODE_SZ, align: 0x1000 });
  phdr(image, 120, { type: 1, flags: 6, offset: DATA_OFF, vaddr: DATA_VA, filesz: DATA_SZ, memsz: DATA_SZ, align: 0x1000 });
  phdr(image, 176, { type: 4, flags: 4, offset: NOTE_OFF, vaddr: NOTE_VA, filesz: note.length, memsz: note.length, align: 4 });

  // Code segment: nop filler (no real instructions modelled here).
  image.fill(0x90, CODE_OFF, CODE_OFF + CODE_SZ);

  // Data segment: the real stock strings at known offsets.
  var sinkOff = DATA_OFF + 0x20;
  var showuiOff = DATA_OFF + 0x80;
  var mapurlOff = DATA_OFF + 0xC0;
  latin1(locate.SINK_STOCK).copy(image, sinkOff);
  latin1(locate.SHOWUI_STOCK).copy(image, showuiOff);
  latin1(locate.MAP_URL).copy(image, mapurlOff);

  return {
    image: image,
    buildId: buildId,
    code: { offset: CODE_OFF, vaddr: CODE_VA, size: CODE_SZ },
    data: { offset: DATA_OFF, vaddr: DATA_VA, size: DATA_SZ },
    sink: { offset: sinkOff, vaddr: DATA_VA + (sinkOff - DATA_OFF) }
  };
}

module.exports = { build: build };
