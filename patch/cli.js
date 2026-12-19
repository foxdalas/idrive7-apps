#!/usr/bin/env node
'use strict';

// Command line for the CarPlay cluster-activation patcher. Node 8.16.2, no
// dependencies. Offline commands only read the target binary; overlay and revert
// write their result to a separate --out file and never to the target. Laying
// the plan over live process memory requires an explicit memory-* command, PID
// and Linux helper. Nothing installs a service or restarts CarPlay.
//
//   patch/cli.js status  <carplay>
//   patch/cli.js probe   <carplay>
//   patch/cli.js plan    <carplay> --sink <url> [--panel high|mid] [--out plan.json]
//   patch/cli.js overlay <carplay> --plan plan.json --out <file>
//   patch/cli.js revert  <carplay> --plan plan.json --out <file>
//   patch/cli.js verify  <carplay> --plan plan.json
//
// verify prints the plan state and exits with a code a script can branch on:
//   0 patched, 10 original, 11 partial, 12 unknown. These stay clear of exit 1,
// which every command (verify included) uses for a failure such as bad
// arguments, an unreadable file or an invalid plan, so a caller can tell a
// clean "original" from an error.

var fs = require('fs');
var writeNew = require('./output.js');
var locate = require('./locate.js');
var plan = require('./plan.js');
var apply = require('./apply.js');

// Which flags each command takes. Every flag carries a value; required ones
// must be present. An unknown flag, a missing value or a stray argument is an
// error rather than being silently ignored.
var COMMANDS = {
  status: {},
  probe: {},
  'activation-probe': {},
  activation: { coding: { required: true }, presentation: {}, geometry: {}, backport: {}, out: {} },
  preload: { plan: { required: true }, out: { required: true } },
  experiment: { out: {}, panel: {} },
  'memory-verify': { plan: { required: true }, pid: { required: true }, helper: { required: true } },
  'memory-overlay': { plan: { required: true }, pid: { required: true }, helper: { required: true } },
  'memory-revert': { plan: { required: true }, pid: { required: true }, helper: { required: true } },
  plan: { sink: { required: true }, panel: {}, out: {} },
  overlay: { plan: { required: true }, out: { required: true } },
  revert: { plan: { required: true }, out: { required: true } },
  verify: { plan: { required: true } }
};

// Kept clear of 1 (the failure code) so a state is never mistaken for an error.
var VERIFY_CODES = { patched: 0, original: 10, partial: 11, unknown: 12 };

function fail(message) {
  console.error('error:', message);
  process.exit(1);
}

// Parse `<file> [--flag value ...]` against the command's flag spec.
function parse(argv, spec) {
  if (!argv.length || argv[0].slice(0, 2) === '--') fail('give the carplay binary path');
  var file = argv.shift();
  var o = {};
  while (argv.length) {
    var token = argv.shift();
    if (token.slice(0, 2) !== '--') fail('unexpected argument "' + token + '"');
    var name = token.slice(2);
    if (!Object.prototype.hasOwnProperty.call(spec, name)) fail('unknown option --' + name);
    if (name in o) fail('--' + name + ' given twice');
    if (!argv.length || argv[0].slice(0, 2) === '--') fail('--' + name + ' needs a value');
    o[name] = argv.shift();
  }
  Object.keys(spec).forEach(function (name) {
    if (spec[name].required && !(name in o)) fail('give --' + name + ' <value>');
  });
  return { file: file, o: o };
}

function readImage(file) {
  try { return fs.readFileSync(file); } catch (e) { fail('cannot read ' + file + ': ' + e.message); }
}
function readPlan(file) {
  var text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { fail('cannot read plan ' + file + ': ' + e.message); }
  var parsed;
  try { parsed = JSON.parse(text); } catch (e) { fail('plan ' + file + ' is not valid JSON: ' + e.message); }
  try { return plan.validate(parsed); } catch (e) { fail(e.message); }
}

function main() {
  var argv = process.argv.slice(2);
  var cmd = argv.shift();
  var spec = Object.prototype.hasOwnProperty.call(COMMANDS, cmd) ? COMMANDS[cmd] : null;
  if (!spec) fail('usage: status|probe|plan|experiment|activation-probe|activation|preload|overlay|revert|verify|memory-verify|memory-overlay|memory-revert (see patch/README.md)');
  var args = parse(argv, spec);
  var file = args.file, o = args.o;

  if (cmd === 'status' || cmd === 'probe') {
    var image = readImage(file);
    var loc = locate.locate(image);
    process.stdout.write('build-id: ' + (loc.buildId || 'unknown') + '\n');
    locate.EDITS.forEach(function (name) {
      var s = loc.edits[name];
      var line = s.ok ? ('offset ' + s.offset + (s.len ? ' len ' + s.len : '')) : ('unresolved: ' + s.reason);
      if (s.ok && s.stock && cmd === 'status') {
        line += ' [' + (image.slice(s.offset, s.offset + s.stock.length).equals(s.stock) ? 'stock' : 'modified') + ']';
      }
      process.stdout.write('  ' + name + ': ' + line + '\n');
    });
    return;
  }

  if (cmd === 'activation-probe') {
    process.stdout.write(JSON.stringify(require('./activation').probe(readImage(file)), null, 2) + '\n');
    return;
  }

  if (cmd === 'activation' || cmd === 'preload') {
    var activation = require('./activation'), reference = readImage(file);
    if (cmd === 'preload') writeNew(o.out, activation.preload(reference, readPlan(o.plan)));
    else {
      var geometry = o.geometry ? JSON.parse(fs.readFileSync(o.geometry, 'utf8')) : null;
      var activationPlan = activation.create(reference, { coding: o.coding, presentation: o.presentation, backport: o.backport, geometry: geometry, target: file });
      var activationJson = JSON.stringify(activationPlan, null, 2) + '\n';
      if (o.out) writeNew(o.out, activationJson); else process.stdout.write(activationJson);
    }
    return;
  }

  if (cmd.indexOf('memory-') === 0) {
    var result = require('./live').run(cmd.slice(7), o.pid, file, readPlan(o.plan), o.helper);
    process.stdout.write(result.output);
    process.exit(result.code);
  }

  if (cmd === 'plan' || cmd === 'experiment') {
    var img = readImage(file);
    var loc2 = locate.locate(img);
    try {
      var p = (cmd === 'experiment' ? plan.nativeExperiment : plan.fromLocate)(img, loc2, { sink: o.sink, panel: o.panel, target: file });
      var json = JSON.stringify(p, null, 2);
      if (o.out) { writeNew(o.out, json); process.stdout.write('wrote ' + o.out + '\n'); }
      else process.stdout.write(json + '\n');
    } catch (e) { fail(e.message); }
    return;
  }

  if (cmd === 'overlay' || cmd === 'revert') {
    var image2 = readImage(file);
    var p2 = readPlan(o.plan);
    try {
      var out = (cmd === 'overlay' ? apply.overlay : apply.revert)(image2, p2);
      writeNew(o.out, out);
      process.stdout.write(cmd + ' -> ' + o.out + ' (' + plan.verify(out, p2) + ')\n');
    } catch (e) { fail(e.message); }
    return;
  }

  if (cmd === 'verify') {
    var image3 = readImage(file);
    var state = plan.verify(image3, readPlan(o.plan));
    process.stdout.write(state + '\n');
    process.exit(VERIFY_CODES[state]);
  }
}

try { main(); } catch (e) { fail(e.message); }
