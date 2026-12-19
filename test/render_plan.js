'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const src = '../apps/foxdalas_dashboard/src/';
class OnlineApp {
  on() {}
  start() { return new Promise(() => {}); }
}
const host = {module:{}, console, require:name =>
  name === 'oap-sdk/src/core/OnlineApp.js' ? OnlineApp : require(src + name)};
vm.runInNewContext(fs.readFileSync(require.resolve(src + 'dashboard.js'),'utf8'), host);
const {attach, previewSettings} = host.module.exports;
const clock = {now:()=>1, schedule:()=>1, cancel:()=>{}};
const frames = [];
const open = plan => attach(frame => frames.push(frame), clock, 200, plan);
const before = previewSettings();
const plan = {target:'foxdalas_dashboard/render-v1', before,
  after:Object.assign({}, before, {compact:true})};
const active = open(plan);
const token = active.connect();
plan.after.compact = false;
assert.strictEqual(previewSettings().compact, true);
for (const invalid of [null, {target:'other'}, {before:plan.after, after:{}},
  {after:Object.assign({},before,{compact:1})}, {after:Object.assign({},before,{grant:true})},
  {before:Object.assign({},before,{night:false})}]) {
  assert.throws(()=>open(invalid && Object.assign({}, plan, invalid)), /render/);
  assert.strictEqual(active.closed,false);
  assert.strictEqual(active.token,token);
}
// Synthetic header and trailer for the renderer's frame checks.
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000440000001e00000000049454e44ae426082','hex');
const input = {png, fresh:true, mapLive:true, slotLocked:false, bmwGuiding:false,
  assistView:false, phoneGuiding:true, turnFresh:true, stockCue:false, sourceCue:false,
  bandClear:true, safeArea:{x:0,y:0,width:1088,height:480}, turn:{kind:'left',meters:50}};
active.frame(token,1,input);
assert(frames.pop().svg.includes('data-layout="compact"'));
const normal = open();
assert.strictEqual(active.closed,true);
assert.strictEqual(frames.pop(),null);
assert.deepStrictEqual(previewSettings(),before);
normal.frame(normal.connect(),1,input);
const frame = frames.pop();
assert(frame.guidance && !frame.svg.includes('data-layout="compact"'));
normal.close();
console.log('Render plan validation, isolation and rollback OK');
