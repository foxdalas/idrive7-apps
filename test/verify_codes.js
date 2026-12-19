'use strict';

// verify exits with a code a script can branch on: 0 patched, 1 original,
// 2 partial, 3 unknown. Exercised against the synthetic fixture in each state.

var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var execFileSync = require('child_process').execFileSync;
var fixture = require('../patch/fixtures/build.js');
var plan = require('../patch/plan.js');
var apply = require('../patch/apply.js');

var cli = path.join(__dirname, '..', 'patch', 'cli.js');
var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-codes-'));
var fx = fixture.build();
var full = plan.assemble(fx.edits, { buildId: fx.buildId });
var planFile = path.join(dir, 'plan.json');
fs.writeFileSync(planFile, JSON.stringify(full));

function verify(image) {
  var bin = path.join(dir, 'bin');
  fs.writeFileSync(bin, image);
  try {
    var stdout = execFileSync(process.execPath, [cli, 'verify', bin, '--plan', planFile], { encoding: 'utf8' });
    return { code: 0, out: stdout.trim() };
  } catch (e) { return { code: e.status, out: String(e.stdout).trim() }; }
}

try {
  var original = fx.image;
  var patched = apply.overlay(original, full);
  var partial = apply.overlay(original, plan.assemble([fx.edits[0]], {})); // one edit applied
  var unknown = Buffer.from(original); unknown[fx.edits[0].offset] = 0x5a; // a region matching neither

  var cases = [[original, 'original', 10], [patched, 'patched', 0], [partial, 'partial', 11], [unknown, 'unknown', 12]];
  cases.forEach(function (c) {
    var r = verify(c[0]);
    assert.strictEqual(r.out, c[1], 'state text for ' + c[1] + ' got ' + r.out);
    assert.strictEqual(r.code, c[2], 'exit code for ' + c[1] + ' got ' + r.code);
    assert.notStrictEqual(r.code, 1, 'a state code must never collide with the error code 1 (' + c[1] + ')');
  });

  // A genuine error (unreadable binary) exits 1, distinct from every state code.
  try {
    execFileSync(process.execPath, [cli, 'verify', path.join(dir, 'nope'), '--plan', planFile],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.fail('verify on a missing binary should fail');
  } catch (e) {
    assert.strictEqual(e.status, 1, 'verify on a missing binary exits 1, not a state code');
  }
  console.log('verify reports each state with a distinct exit code, clear of the error code');
} finally {
  fs.readdirSync(dir).forEach(function (f) { fs.unlinkSync(path.join(dir, f)); });
  fs.rmdirSync(dir);
}
