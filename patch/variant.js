'use strict';

// Two independently inspected BMW binaries (030 and 036) use this switch.
// Match instructions, the complete table semantics, and the diagnostic xref;
// neither a build-specific offset nor a bare byte match authorizes an edit.
var SIGNATURE = Buffer.from('803f0b777a0fb607488d15', 'hex');
var TAIL = Buffer.from('486304824801d0ffe0', 'hex');
var LABEL = Buffer.from('bool pmcommon::coding::codingToInternal(const CodingKOMBI_HUD::eKI_KOMBI_VARIANT&, pmcommon::coding::KombiVariant::Values&)\0');

function find(image, elf) {
  if (!elf) return { ok: false, reason: 'variant requires an ELF image' };
  function span(off, len, executable) {
    if (off === null || off < 0 || off + len > image.length) return false;
    var s = elf.loadAtOffset(off);
    return !!s && off + len <= s.offset + s.filesz && (!executable || elf.isExec(off));
  }
  var matches = [], at = -1;
  while ((at = image.indexOf(SIGNATURE, at + 1)) >= 0) {
    if (!span(at, 24, true) || !image.slice(at + 15, at + 24).equals(TAIL)) continue;
    var tableVA = elf.vaddrOf(at) + 15 + image.readInt32LE(at + 11);
    var table = elf.offsetOf(tableVA);
    if (!span(table, 48, false)) continue;
    var values = [], targets = [], valid = true;
    for (var i = 0; i < 12; i++) {
      var dest = elf.offsetOf(tableVA + image.readInt32LE(table + i * 4));
      if (!span(dest, 11, true) || image[dest] !== 0xc7 || image[dest + 1] !== 6 ||
          image.toString('hex', dest + 6, dest + 11) !== 'b801000000') { valid = false; break; }
      values.push(image.readUInt32LE(dest + 2)); targets.push(dest);
    }
    if (!valid || values.join(',') !== '3,2,2,2,2,2,2,2,2,0,1,2') continue;
    if (![1,2,3,4,5,6,7,8,11].every(function (n) { return targets[n] === targets[1]; })) continue;
    // The out-of-range branch references the converter's exact diagnostic.
    var fallback = at + 5 + image.readInt8(at + 4), labelled = false;
    if (!span(fallback, 80, true)) continue;
    for (var j = fallback; j + 7 <= fallback + 80; j++) {
      if (image.toString('hex', j, j + 3) !== '488d0d') continue;
      var label = elf.offsetOf(elf.vaddrOf(j) + 7 + image.readInt32LE(j + 3));
      if (span(label, LABEL.length, false) && image.slice(label, label + LABEL.length).equals(LABEL)) labelled = true;
    }
    if (!labelled) continue;
    matches.push({ ok: true, kind: 'bytes', offset: table + 28, len: 4,
      vaddr: tableVA + 28, stock: Buffer.from(image.slice(table + 28, table + 32)),
      replacement: Buffer.from(image.slice(table + 36, table + 40)) });
  }
  return matches.length === 1 ? matches[0] : { ok: false,
    reason: matches.length ? 'ambiguous variant converters' : 'confirmed variant converter not found' };
}
module.exports = { find: find };
