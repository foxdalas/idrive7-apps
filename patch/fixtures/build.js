'use strict';

// Build a synthetic stand-in for the CarPlay binary so the plan/apply/verify
// engine can be tested end to end without the car's real file. The bytes here
// are invented for the test: real offsets, variant values and code patterns can
// only come from the actual /usr/bin/carplay once it is pulled from the unit.
//
// The blob carries a GNU build-id note, the real stock sink-URL string (so the
// content locator can find it), and one region per edit with a known stock and
// patched value. Regions are spaced so none overlaps.

var locate = require('../locate.js');

function latin1(s) { return Buffer.from(s, 'latin1'); }

// A fixed-length string slot filled with `stock`, NUL-padded to `len`.
function slot(stock, len) {
  var b = Buffer.alloc(len);
  latin1(stock).copy(b);
  return b;
}

function build() {
  var image = Buffer.alloc(0x1000); // zero-filled; strings are NUL-terminated by the gaps

  // GNU build-id note at 0x40.
  var note = Buffer.concat([
    Buffer.from([0x04, 0, 0, 0, 0x14, 0, 0, 0, 0x03, 0, 0, 0, 0x47, 0x4e, 0x55, 0x00]),
    Buffer.from('1122334455667788990011223344556677889900', 'hex')
  ]);
  note.copy(image, 0x40);

  // Each edit: name, offset, stock bytes, patched bytes (equal length).
  var showuiLen = locate.SHOWUI_MAP.length;   // slot wide enough to extend
  var mapurlLen = locate.MAP_URL.length;
  var specs = [
    { name: 'variant', offset: 0x100, from: Buffer.from('07000000', 'hex'), to: Buffer.from('09000000', 'hex') },
    { name: 'sink', offset: 0x200, from: slot(locate.SINK_STOCK, locate.SINK_STOCK.length),
      to: slot('udp://127.0.0.1:5959', locate.SINK_STOCK.length) },
    { name: 'selfstart', offset: 0x300, from: Buffer.from('e800000000', 'hex'), to: Buffer.from('e811223344', 'hex') },
    { name: 'resolution', offset: 0x380, from: Buffer.from('aabbccdd11223344', 'hex'),
      to: Buffer.from('aabbccdd55667788', 'hex') },
    { name: 'mapurl', offset: 0x480, from: slot('', mapurlLen), to: slot(locate.MAP_URL, mapurlLen) },
    { name: 'showui', offset: 0x500, from: slot(locate.SHOWUI_STOCK, showuiLen), to: slot(locate.SHOWUI_MAP, showuiLen) },
    { name: 'fps', offset: 0x600, from: Buffer.from('3c', 'hex'), to: Buffer.from('1e', 'hex') }
  ];

  specs.forEach(function (s) { s.from.copy(image, s.offset); });

  var edits = specs.map(function (s) {
    return { name: s.name, offset: s.offset, from: s.from.toString('hex'), to: s.to.toString('hex') };
  });
  return { image: image, edits: edits, buildId: '1122334455667788990011223344556677889900' };
}

module.exports = { build: build };
