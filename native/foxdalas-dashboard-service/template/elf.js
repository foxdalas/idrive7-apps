'use strict';

// A minimal, defensive ELF64 reader for x86-64, written from the ELF spec. It
// is used to read the target CarPlay binary: map a file offset to its virtual
// address and back, tell whether an offset lies in executable code, and read
// the GNU build-id. It parses only what the locator needs and treats the file
// as untrusted: every field is bounds-checked and a malformed file throws
// rather than reading out of range.

var EI = { MAG: '7f454c46', CLASS64: 2, DATA_LE: 1 };
var EM_X86_64 = 0x3e;
var PT_LOAD = 1, PT_NOTE = 4;
var PF_X = 1, PF_W = 2, PF_R = 4;
var NT_GNU_BUILD_ID = 3;
var EHSIZE = 64, PHENTSIZE = 56;

// Read a 64-bit little-endian value. Our files are a few MiB, so the value fits
// in a JS number exactly; a high word beyond 2^53 is rejected.
function u64(buf, at) {
  if (at + 8 > buf.length) throw new RangeError('ELF: truncated 64-bit field at ' + at);
  var lo = buf.readUInt32LE(at), hi = buf.readUInt32LE(at + 4);
  if (hi > 0x1fffff) throw new RangeError('ELF: 64-bit field too large at ' + at);
  return hi * 0x100000000 + lo;
}

function parse(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < EHSIZE) throw new RangeError('ELF: too short');
  if (buf.toString('hex', 0, 4) !== EI.MAG) throw new Error('ELF: bad magic');
  if (buf[4] !== EI.CLASS64) throw new Error('ELF: not 64-bit');
  if (buf[5] !== EI.DATA_LE) throw new Error('ELF: not little-endian');
  if (buf.readUInt16LE(18) !== EM_X86_64) throw new Error('ELF: not x86-64');

  if (buf[6] !== 1 || buf.readUInt32LE(20) !== 1) throw new Error('ELF: unsupported version');
  if (buf.readUInt16LE(52) !== EHSIZE) throw new Error('ELF: incorrect header size');
  var phoff = u64(buf, 32);
  var phentsize = buf.readUInt16LE(54);
  var phnum = buf.readUInt16LE(56);
  if (phentsize !== PHENTSIZE) throw new Error('ELF: unexpected program-header size ' + phentsize);
  if (phoff < EHSIZE || phnum === 0 || phoff + phnum * phentsize > buf.length) throw new RangeError('ELF: program headers out of range');

  var segments = [];
  for (var i = 0; i < phnum; i++) {
    var p = phoff + i * phentsize;
    var type = buf.readUInt32LE(p);
    var flags = buf.readUInt32LE(p + 4);
    var offset = u64(buf, p + 8);
    var vaddr = u64(buf, p + 16);
    var filesz = u64(buf, p + 32);
    var memsz = u64(buf, p + 40);
    if (offset + filesz > buf.length) throw new RangeError('ELF: segment ' + i + ' past end of file');
    if (type === PT_LOAD && filesz > memsz) throw new Error('ELF: file size exceeds memory size');
    if (!Number.isSafeInteger(vaddr + memsz)) throw new Error('ELF: virtual range overflow');
    segments.push({ type: type, flags: flags, offset: offset, vaddr: vaddr, filesz: filesz, memsz: memsz });
  }
  return new Elf(buf, segments);
}

function Elf(buf, segments) {
  this.buf = buf;
  this.segments = segments;
  this.loads = segments.filter(function (s) { return s.type === PT_LOAD; });
}

// The PT_LOAD segment whose file range contains `offset`, or null.
Elf.prototype.loadAtOffset = function (offset) {
  for (var i = 0; i < this.loads.length; i++) {
    var s = this.loads[i];
    if (offset >= s.offset && offset < s.offset + s.filesz) return s;
  }
  return null;
};

// Virtual address of a file offset, or null if it is not in a loaded segment.
Elf.prototype.vaddrOf = function (offset) {
  var s = this.loadAtOffset(offset);
  return s ? s.vaddr + (offset - s.offset) : null;
};

// File offset of a virtual address, or null.
Elf.prototype.offsetOf = function (vaddr) {
  for (var i = 0; i < this.loads.length; i++) {
    var s = this.loads[i];
    if (vaddr >= s.vaddr && vaddr < s.vaddr + s.filesz) return s.offset + (vaddr - s.vaddr);
  }
  return null;
};

// Is `offset` inside an executable (code) segment?
Elf.prototype.isExec = function (offset) {
  var s = this.loadAtOffset(offset);
  return !!s && (s.flags & PF_X) !== 0;
};

// The GNU build-id as hex, read from a PT_NOTE segment, or null.
Elf.prototype.buildId = function () {
  for (var i = 0; i < this.segments.length; i++) {
    var s = this.segments[i];
    if (s.type !== PT_NOTE) continue;
    var at = s.offset, end = s.offset + s.filesz;
    while (at + 12 <= end) {
      var namesz = this.buf.readUInt32LE(at);
      var descsz = this.buf.readUInt32LE(at + 4);
      var type = this.buf.readUInt32LE(at + 8);
      var nameAt = at + 12;
      var descAt = nameAt + (Math.ceil(namesz / 4) * 4);
      var next = descAt + (Math.ceil(descsz / 4) * 4);
      if (nameAt + namesz > end || next > end) throw new Error('ELF: note outside segment');
      var name = this.buf.toString('latin1', nameAt, nameAt + namesz).replace(/\0+$/, '');
      if (type === NT_GNU_BUILD_ID && name === 'GNU') return this.buf.toString('hex', descAt, descAt + descsz);
      at = next;
    }
  }
  return null;
};

module.exports = { parse: parse, PT_LOAD: PT_LOAD, PT_NOTE: PT_NOTE, PF_X: PF_X, PF_W: PF_W, PF_R: PF_R };
