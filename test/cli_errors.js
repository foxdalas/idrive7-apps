'use strict';

// The CLI must report a clean 'error: <message>' and exit 1 on bad input, never
// crash with a ReferenceError or stack trace. A non-zero exit code alone is not
// enough to prove that, so every case checks stderr too. This also covers the
// strict argument parsing (unknown flags, missing values, stray arguments) and
// the plan validation (malformed or empty plans).

var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var execFileSync = require('child_process').execFileSync;

var cli = path.join(__dirname, '..', 'patch', 'cli.js');
var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-errors-'));
var bin = path.join(dir, 'binary');
var missing = path.join(dir, 'missing');
var good = path.join(dir, 'good.json');
var empty = path.join(dir, 'empty.json');
var notjson = path.join(dir, 'bad.json');
var out = path.join(dir, 'out.bin');
fs.writeFileSync(bin, Buffer.alloc(16));
fs.writeFileSync(good, '{"version":1,"edits":[{"name":"x","offset":0,"from":"00","to":"11"}]}');
fs.writeFileSync(empty, '{"version":1,"edits":[]}');
fs.writeFileSync(notjson, 'not json');

function run(args) {
  try {
    execFileSync(process.execPath, [cli].concat(args), { stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, stderr: '' };
  } catch (e) { return { code: e.status, stderr: String(e.stderr) }; }
}

try {
  [
    [[], 'usage'],
    [['bogus'], 'usage'],
    [['status'], 'carplay binary path'],
    [['status', '--sink', 'x'], 'carplay binary path'],      // a flag where the file must be
    [['status', missing], 'cannot read'],
    [['status', bin, 'extra'], 'unexpected argument'],         // stray positional
    [['plan', bin], 'give --sink'],                            // missing required flag
    [['plan', bin, '--bogus', 'x'], 'unknown option --bogus'],
    [['plan', bin, '--sink'], '--sink needs a value'],
    [['plan', bin, '--sink', 'a', '--sink', 'b'], '--sink given twice'],
    [['overlay', bin], 'give --plan'],
    [['overlay', bin, '--plan', good], 'give --out'],
    [['overlay', bin, '--plan', empty, '--out', out], 'plan has no edits'],
    [['overlay', bin, '--plan', notjson, '--out', out], 'not valid JSON'],
    [['verify', bin], 'give --plan']
  ].forEach(function (c) {
    var r = run(c[0]);
    var label = c[0].join(' ') || '(no args)';
    assert.strictEqual(r.code, 1, 'exit 1 for: ' + label + ' got ' + r.code);
    assert(/^error: /m.test(r.stderr), 'clean error line for: ' + label + ' got: ' + r.stderr);
    assert(r.stderr.indexOf(c[1]) >= 0, 'message mentions "' + c[1] + '" for: ' + label + ' got: ' + r.stderr);
    assert(!/ReferenceError|is not defined|at Object\.</.test(r.stderr), 'no crash for: ' + label);
    if (c[0].indexOf('--out') >= 0) assert(!fs.existsSync(out), 'a refused command writes no output file: ' + label);
  });
  assert(!fs.existsSync(out), 'no output file after the whole bad-input matrix');
  console.log('CLI error paths, strict arguments and plan validation report cleanly and exit 1');
} finally {
  fs.readdirSync(dir).forEach(function (f) { fs.unlinkSync(path.join(dir, f)); });
  fs.rmdirSync(dir);
}
