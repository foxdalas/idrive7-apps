'use strict';

// Independent locator for the CarPlay cluster-activation edits.
//
// The upstream project informs the research direction; this module uses local
// ELF content and independently inspected converter instructions. No upstream
// implementation files or build-specific offset tables are imported here.
// Variant and sink resolve; lifecycle, geometry and URL code sites remain
// unresolved. See CARPLAY-NATIVE.md: native experiments preserve the stock
// transport and do not require the legacy capture pipeline's complete edit set.

// Facts about the stock binary. These are strings/values in BMW's own file.
var SINK_STOCK = 'avb://media_transport.avb_streaming.15?mime_type=video/H264';
var SHOWUI_STOCK = 'maps:/car/instrumentcluster';
var SHOWUI_MAP = 'maps:/car/instrumentcluster/map';
var MAP_URL = 'maps:/car/instrumentcluster/map';

// The IC_HIGH geometry --panel high advertises: the 1088x480 central map area,
// 138x61 mm of glass. Physical size tells our geometry from a build's stock one.
var RES_HIGH = { w: 1088, h: 480, mmw: 138, mmh: 61 };

var NEEDS_TARGET = 'code-pattern site; not resolvable from content alone, needs the target binary';

var elf = require('./elf.js');

function buf(s) { return Buffer.from(s, 'latin1'); }

// Find exactly one occurrence of a byte string; ok:false if absent or ambiguous.
function unique(image, needle) {
  var first = image.indexOf(needle);
  if (first < 0) return { ok: false, reason: 'not found' };
  var second = image.indexOf(needle, first + 1);
  if (second >= 0) return { ok: false, reason: 'ambiguous (' + (second) + ')' };
  return { ok: true, offset: first };
}

// The sink URL slot. Anchored on the stable, mime-typed prefix (unique across
// builds; a plain avb://media_transport.avb_streaming.15 without the mime type
// is a different stream and is not matched). The slot runs to the terminating
// NUL, so a build that appends a query tail such as
// "&packet_burst=5&packet_rate=1400000" (seen in 036_010_004) is overwritten
// whole, not left with a dangling suffix. The stock bytes are the binary's own,
// not a hardcoded constant, so classify and revert compare against what is
// actually there.
function sinkSite(image) {
  var at = unique(image, buf(SINK_STOCK));
  if (!at.ok) return { ok: false, reason: 'sink URL ' + at.reason };
  var nul = image.indexOf(0, at.offset);
  if (nul < 0 || nul - at.offset > 512) return { ok: false, reason: 'sink URL not terminated' };
  var stock = Buffer.from(image.slice(at.offset, nul));
  return { ok: true, kind: 'string', offset: at.offset, len: stock.length, stock: stock };
}

// The GNU build-id from an ELF .note.gnu.build-id note, or null.
// Note layout: namesz=4, descsz=0x14, type=3, name 'GNU\0', then 20-byte id.
function buildId(image) {
  var sig = Buffer.from([0x04, 0, 0, 0, 0x14, 0, 0, 0, 0x03, 0, 0, 0, 0x47, 0x4e, 0x55, 0x00]);
  var at = image.indexOf(sig);
  if (at < 0 || at + sig.length + 20 > image.length) return null;
  return image.slice(at + sig.length, at + sig.length + 20).toString('hex');
}

// Locate every edit site in `image`. Returns { buildId, elf, edits: {...} }.
// Each result is { ok, kind, offset, len, stock, vaddr } or { ok:false, reason }.
// When the image is a valid ELF the build-id comes from its note and the sink
// site carries a virtual address; otherwise a flat scan is used as a fallback.
function locate(image) {
  if (!Buffer.isBuffer(image)) throw new TypeError('image must be a Buffer');
  var parsed = null;
  if (image.toString('hex', 0, 4) === '7f454c46') parsed = elf.parse(image);
  var sink = sinkSite(image);
  if (sink.ok && parsed) sink.vaddr = parsed.vaddrOf(sink.offset);
  return {
    buildId: parsed ? parsed.buildId() : buildId(image),
    elf: !!parsed,
    edits: {
      sink: sink,
      // showui's stock URL is a literal we can find, but extending it to
      // ".../map" needs the slot's capacity, which only the target shows.
      showui: { ok: false, reason: 'URL slot capacity unknown without the target binary' },
      variant: require('./variant.js').find(image, parsed),
      selfstart: { ok: false, reason: NEEDS_TARGET },
      resolution: { ok: false, reason: NEEDS_TARGET },
      mapurl: { ok: false, reason: NEEDS_TARGET },
      fps: { ok: false, reason: NEEDS_TARGET }
    }
  };
}

module.exports = {
  locate: locate,
  buildId: buildId,
  SINK_STOCK: SINK_STOCK,
  SHOWUI_STOCK: SHOWUI_STOCK,
  SHOWUI_MAP: SHOWUI_MAP,
  MAP_URL: MAP_URL,
  RES_HIGH: RES_HIGH,
  // The full set of edits activation needs, in the order a plan lists them.
  EDITS: ['variant', 'sink', 'selfstart', 'resolution', 'mapurl', 'showui', 'fps'],
  // The edits a build may legitimately lack without failing activation.
  OPTIONAL: ['mapurl', 'showui', 'fps']
};
