'use strict';

// Apply or revert a plan against an image buffer, and read one edit's state.
//
// These functions produce a new buffer and never touch a file: `overlay` is how
// a test or an in-memory loader computes the patched bytes, `revert` the stock
// bytes. The experimental Linux helper can apply the same regions to process
// memory; this module itself never accesses a live process.
//
// overlay is stock -> patched and idempotent on an already-patched region;
// revert is patched -> stock and idempotent on a stock region. A region that
// reads as neither (a half-written edit, or the wrong binary) aborts the whole
// operation, so a buffer is never left half-applied.

var plans = require('./plan.js');

function bytes(h) { return Buffer.from(h, 'hex'); }

// 'from', 'to', or null for a region that matches neither.
function state(image, e) {
  var from = bytes(e.from), to = bytes(e.to);
  var slice = image.slice(e.offset, e.offset + from.length);
  if (slice.length !== from.length) return null;
  if (slice.equals(to)) return 'to';
  if (slice.equals(from)) return 'from';
  return null;
}

function transform(image, plan, want, write) {
  var before = plans.verify(image, plan);
  if (before === 'unknown') throw new Error('region matches neither stock nor patched; aborting');
  var out = Buffer.from(image); // copy; inputs are never mutated
  plan.edits.forEach(function (e) {
    var from = bytes(e.from), to = bytes(e.to);
    if (e.offset < 0 || e.offset + from.length > out.length) {
      throw new RangeError(e.name + ': offset ' + e.offset + ' outside image');
    }
    var s = state(out, e);
    if (s === null) throw new Error(e.name + ': region matches neither stock nor patched; aborting');
    if (s === want) (write === 'to' ? to : from).copy(out, e.offset);
    // s === write already: idempotent, leave as is.
  });
  if (plans.verify(out, plan) !== (write === 'to' ? 'patched' : 'original'))
    throw new Error('output verification failed');
  return out;
}

// Stock -> patched. Aborts if any region is neither.
function overlay(image, plan) { return transform(image, plan, 'from', 'to'); }

// Patched -> stock. Aborts if any region is neither.
function revert(image, plan) { return transform(image, plan, 'to', 'from'); }

module.exports = { overlay: overlay, revert: revert, state: state };
