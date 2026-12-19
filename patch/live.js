'use strict';

// Prepare a bounded binary request for the Linux helper. No shell, sudo, SSH,
// process discovery or implicit application. The caller supplies the PID.
var fs = require('fs');
var cp = require('child_process');
var plans = require('./plan');
var elf = require('./elf');

function request(image, plan) {
  plans.validate(plan);
  plans.verify(image, plan);
  var parsed = elf.parse(image);
  if (!plan.buildId || parsed.buildId() !== plan.buildId)
    throw new Error('live operation requires a matching ELF build-id');
  if (image.length > 128 * 1024 * 1024 || plan.edits.length > 256)
    throw new Error('live request exceeds helper limits');
  // The reference is always the original executable, even when reverting.
  plan.edits.forEach(function (e) {
    if (plans.classify(image, e) !== 'original' || e.from.toLowerCase() === e.to.toLowerCase())
      throw new Error(e.name + ': live reference must contain distinct stock bytes');
    var s = parsed.loadAtOffset(e.offset), n = e.from.length / 2;
    if (!s || n > 65536 || e.offset + n > s.offset + s.filesz)
      throw new Error(e.name + ': edit must fit one file-backed load segment');
  });
  var header = Buffer.alloc(16);
  header.write('CPMEM001'); header.writeUInt32LE(image.length, 8);
  header.writeUInt32LE(plan.edits.length, 12);
  var chunks = [header, image];
  plan.edits.forEach(function (e) {
    var h = Buffer.alloc(12);
    h.writeUInt32LE(e.offset >>> 0, 0);
    h.writeUInt32LE(Math.floor(e.offset / 0x100000000), 4);
    h.writeUInt32LE(e.from.length / 2, 8);
    chunks.push(h, Buffer.from(e.from, 'hex'), Buffer.from(e.to, 'hex'));
  });
  return Buffer.concat(chunks);
}
function run(mode, pid, imagePath, plan, helper) {
  if (plan && plan.purpose === 'carplay-activation' && mode !== 'verify')
    throw new Error('activation contains startup/static-initializer edits; use the preload loader');
  if (['verify', 'overlay', 'revert'].indexOf(mode) < 0) throw new Error('invalid live mode');
  if (!/^[1-9][0-9]*$/.test(String(pid)) || Number(pid) > 2147483647)
    throw new Error('PID must be a positive Linux process ID');
  var input = request(fs.readFileSync(imagePath), plan);
  var r = cp.spawnSync(helper, [mode, String(pid), imagePath], { input: input, maxBuffer: 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.signal) throw new Error('helper terminated by ' + r.signal + '; inspect target before resuming');
  if ([0, 10, 11, 12].indexOf(r.status) < 0 || (mode !== 'verify' && r.status !== 0))
    throw new Error((r.stderr || '').toString().trim() || 'live helper failed');
  return { code: r.status, output: r.stdout.toString() };
}
module.exports = { request: request, run: run };
