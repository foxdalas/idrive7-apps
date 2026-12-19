'use strict';
// Run with node test/package.js [path-to-linked.tgz].
const assert = require('assert');
const {execFileSync} = require('child_process');
const app = '../apps/foxdalas_dashboard/';
const spec = require(app + 'mgu-app.json');
const meta = require(app + 'package/package.json');
const ui = require(app + 'package/rhmiData/application.json').application;
const lock = require(app + 'package/npm-shrinkwrap.json');
const manifest = require(app + 'package/manifest.json');
const streamService = 'de.bmw.infotainment.navigation.projectedmodeguiding.ProjectedModeGuiding';
assert.deepStrictEqual(manifest.proxies[streamService], {instances:['Main_Instance'],
  attributes:{}, broadcasts:['streamCommandChanged'], methods:[]});
assert.strictEqual(spec.version, meta.version);
assert.strictEqual(ui.version, meta.version);
assert.strictEqual(spec.id, meta.name);
assert(meta.files.includes('npm-shrinkwrap.json'));
assert.deepStrictEqual(lock, {name:meta.name, version:meta.version,
  lockfileVersion:1, requires:true, dependencies:{}});
if (process.argv[2]) {
  const file = process.argv[2];
  const list = execFileSync('tar', ['-tzf',file], {encoding:'utf8'}).trim().split('\n');
  for (const name of ['package.json','npm-shrinkwrap.json','manifest.json','permissions.json',
    meta.main,'javascript/runnerConfig.json','javascript/app.js','rhmiData/application.json'])
    assert.strictEqual(list.filter(f=>f===name).length, 1, name);
  const read = name => JSON.parse(execFileSync('tar',['-xOzf',file,name], {encoding:'utf8'}));
  assert.deepStrictEqual(read('npm-shrinkwrap.json'),lock);
  assert.deepStrictEqual(read('manifest.json').proxies[streamService],manifest.proxies[streamService]);
  assert.strictEqual(read('package.json').version,lock.version);
  assert.strictEqual(read('package.json').name,lock.name);
}
console.log('Dashboard ' + spec.version + ' dependency metadata OK');

const base = __dirname + '/' + app + 'package/rhmiData/uiDescriptions/ID7/';
const screen = require(base+'uiDescription.json');
const xml = require('fs').readFileSync(base+'application.xml','utf8');
const nodes = screen.containers['1'].components;
assert.deepStrictEqual(Object.keys(screen.containers),['1']);
assert.strictEqual(Object.keys(nodes).length,19);
assert.strictEqual(nodes[10].type,'title');
assert.strictEqual((xml.match(/type="button"/g)||[]).length,4);
assert.strictEqual((xml.match(/<component /g)||[]).length,19);
for (const id of [11,12,13,14,15,16,17,18,21,22,23,24]) {
  assert.strictEqual(nodes[id].type,'label');
  assert.strictEqual(nodes[id].properties.Focusable.value,0);
  assert(xml.includes('<component id="'+id+'" type="label" widget="LT_Label_1Row">'));
}
for (const id of [19,20]) { assert.strictEqual(nodes[id].type,'button'); assert.strictEqual(nodes[id].properties.Enabled.value,0); }
assert.strictEqual(nodes[25].type,'button');assert.strictEqual(nodes[25].properties.Enabled.value,1);
console.log('One state, diagnostic rows, download address/QR and four buttons (two initially disabled patch controls)');
