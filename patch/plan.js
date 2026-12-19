'use strict';

// Build and read an activation plan. A plan is a list of edits, each a fixed
// region of the binary with its stock bytes (`from`) and patched bytes (`to`)
// of equal length. The plan is what an in-memory loader applies to the live
// process; the file on disk is never changed by applying it (see README).
//
// This module is generic over edits, so a plan assembled from located sites and
// a plan assembled from a fixture's known sites go through the same checks.

var locate = require('./locate.js');

function hex(b) { return b.toString('hex'); }
function bytes(h) { return Buffer.from(h, 'hex'); }

// A fixed-length string slot: the new value, NUL-padded, never longer.
function stringEdit(name, site, value) {
  var next = Buffer.from(String(value), 'latin1');
  if (next.length > site.len) {
    throw new RangeError(name + ': "' + value + '" is ' + next.length +
      ' bytes, slot holds ' + site.len);
  }
  var padded = Buffer.alloc(site.len);
  next.copy(padded);
  return edit(name, site.offset, site.stock, padded);
}

// One edit from explicit stock/patched buffers of equal length.
function edit(name, offset, from, to) {
  if (!Buffer.isBuffer(from) || !Buffer.isBuffer(to)) throw new TypeError(name + ': from/to must be Buffers');
  if (from.length !== to.length) throw new RangeError(name + ': from/to differ in length');
  if (!from.length) throw new RangeError(name + ': empty edit');
  return { name: name, offset: offset, from: hex(from), to: hex(to) };
}

// What a single edit reads as in `image`: original, patched, or unknown.
function classify(image, e) {
  var from = bytes(e.from), to = bytes(e.to);
  var slice = image.slice(e.offset, e.offset + from.length);
  if (slice.length !== from.length) return 'unknown';
  if (slice.equals(to)) return 'patched';
  if (slice.equals(from)) return 'original';
  return 'unknown';
}

// The plan's overall state across its edits.
function verify(image, plan) {
  validate(plan);
  if (!Buffer.isBuffer(image)) throw new TypeError('image must be a Buffer');
  if (plan.buildId && locate.locate(image).buildId !== plan.buildId)
    throw new Error('binary build-id does not match plan');
  if (plan.imageSha256) {
    var normalized = Buffer.from(image);
    plan.edits.forEach(function(e) {
      var actual = classify(image,e);
      if (actual === 'patched') bytes(e.from).copy(normalized,e.offset);
    });
    if (require('crypto').createHash('sha256').update(normalized).digest('hex') !== plan.imageSha256)
      throw new Error('binary SHA-256 does not match plan');
  }
  var seen = {};
  plan.edits.forEach(function (e) { seen[classify(image, e)] = true; });
  if (seen.unknown) return 'unknown';
  if (seen.original && seen.patched) return 'partial';
  if (seen.patched) return 'patched';
  return 'original';
}

function isHex(s) { return typeof s === 'string' && s.length > 0 && s.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(s); }

// Reject anything that is not a well-formed, non-empty plan. Used on a plan
// read from disk, which is untrusted: an empty or malformed plan must fail
// loudly, never silently apply nothing or crash mid-iteration.
function validate(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('plan is not an object');
  if (p.version !== 1) throw new Error('unsupported plan version');
  if (p.buildId != null && !isHex(p.buildId)) throw new Error('invalid build-id');
  if (p.imageSha256 != null && !/^[0-9a-f]{64}$/.test(p.imageSha256)) throw new Error('invalid image SHA-256');
  if (!Array.isArray(p.edits) || !p.edits.length) throw new Error('plan has no edits');
  p.edits.forEach(function (e, i) {
    var where = 'plan edit ' + i + (e && typeof e.name === 'string' ? ' (' + e.name + ')' : '');
    if (!e || typeof e !== 'object') throw new Error(where + ': not an object');
    if (typeof e.name !== 'string' || !e.name) throw new Error(where + ': missing name');
    if (!Number.isSafeInteger(e.offset) || e.offset < 0) throw new Error(where + ': offset must be a non-negative integer');
    if (!isHex(e.from) || !isHex(e.to)) throw new Error(where + ': from/to must be even-length hex');
    if (e.from.length !== e.to.length) throw new Error(where + ': from/to differ in length');
  });
  var spans = p.edits.map(function(e) {
    var end = e.offset + e.from.length / 2;
    if (!Number.isSafeInteger(end)) throw new Error('edit end exceeds safe integer');
    return {start:e.offset, end:end};
  }).sort(function(a,b) { return a.start-b.start; });
  for (var i=1;i<spans.length;i++)
    if (spans[i].start < spans[i-1].end) throw new Error('plan edits overlap');
  return p;
}

// Validate a set of edits (no overlaps, sane offsets) and wrap them in a plan.
function assemble(edits, meta) {
  if (!Array.isArray(edits) || !edits.length) throw new RangeError('a plan needs at least one edit');
  var spans = edits.map(function (e) {
    var len = bytes(e.from).length;
    return { name: e.name, lo: e.offset, hi: e.offset + len };
  }).sort(function (a, b) { return a.lo - b.lo; });
  for (var i = 1; i < spans.length; i++) {
    if (spans[i].lo < spans[i - 1].hi) {
      throw new RangeError('edits ' + spans[i - 1].name + ' and ' + spans[i].name + ' overlap');
    }
  }
  var plan = { version: 1, target: (meta && meta.target) || '/usr/bin/carplay',
    buildId: (meta && meta.buildId) || null, panel: (meta && meta.panel) || null, edits: edits };
  return validate(plan);
}

// A deliberately narrow research plan: enables only the confirmed converter
// change. Retains the stock AVB sink, geometry, URLs and lifecycle. This is not
// a claim that the display will negotiate or become visible on variant 7.
function nativeExperiment(image, loc, opts) {
  opts = opts || {};
  if (opts.panel && opts.panel !== 'high') throw new Error('only the high variant experiment is implemented');
  var site = loc.edits.variant;
  if (!site || !site.ok) throw new Error('variant unresolved: ' + (site && site.reason));
  if (!Buffer.isBuffer(site.stock) || !Buffer.isBuffer(site.replacement))
    throw new Error('variant lacks explicit bytes');
  if (!image.slice(site.offset, site.offset + site.stock.length).equals(site.stock))
    throw new Error('variant stock bytes do not match image');
  var p = assemble([edit('variant', site.offset, site.stock, site.replacement)],
    { buildId: loc.buildId, panel: 'high', target: opts.target });
  p.purpose = 'native-display-experiment';
  p.transport = 'stock';
  return p;
}

// Assemble a plan from located sites. opts: { sink: <url>, panel, target }.
// Throws, listing reasons, if any required (non-optional) edit is unresolved:
// a partial plan would advertise the cluster display without delivering a
// readable stream, so we refuse rather than guess.
function fromLocate(image, loc, opts) {
  opts = opts || {};
  if (opts.panel && opts.panel !== 'high') throw new Error('only the high panel is implemented');
  var edits = [];
  var missing = [];
  locate.EDITS.forEach(function (name) {
    var site = loc.edits[name];
    if (name === 'sink') {
      if (!site.ok) { missing.push('sink (' + site.reason + ')'); return; }
      if (!opts.sink) { missing.push('sink (no target URL given)'); return; }
      edits.push(stringEdit('sink', site, opts.sink));
      return;
    }
    if (site.ok) {
      if (site.kind !== 'bytes' || !Buffer.isBuffer(site.stock) || !Buffer.isBuffer(site.replacement))
        throw new Error(name + ': resolved site lacks explicit stock/replacement bytes');
      if (!image.slice(site.offset, site.offset + site.stock.length).equals(site.stock))
        throw new Error(name + ': stock bytes do not match image');
      edits.push(edit(name, site.offset, site.stock, site.replacement));
    } else if (locate.OPTIONAL.indexOf(name) < 0) missing.push(name + ' (' + site.reason + ')');
  });
  if (missing.length) {
    var err = new Error('cannot plan activation: unresolved required edits:\n  - ' + missing.join('\n  - '));
    err.missing = missing;
    throw err;
  }
  return assemble(edits, { buildId: loc.buildId, panel: opts.panel || 'high', target: opts.target });
}

module.exports = {
  stringEdit: stringEdit,
  edit: edit,
  classify: classify,
  verify: verify,
  validate: validate,
  assemble: assemble,
  nativeExperiment: nativeExperiment,
  fromLocate: fromLocate
};
