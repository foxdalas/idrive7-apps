'use strict';
const assert = require('assert');
const api = require('../apps/foxdalas_dashboard/src/lanes');
const profile = require('../apps/foxdalas_dashboard/src/navigation_profile');
const monitorAPI = require('../apps/foxdalas_dashboard/src/monitor');
const copy = v=>JSON.parse(JSON.stringify(v));
const raw = {carPositionLaneIndex:1,rows:[{uid:'18446744073709551615',unreliable:false,
  recommendedCarPositionLaneIndex:1,bargraphProgress:50,laneMarkers:[1,2,1],
  lanes:[{directionToFollow:1,otherDirections:[],directionsToFollow:[1],
    isHighlighted:false,additionalLaneInfo:0},
  {directionToFollow:5,otherDirections:[],directionsToFollow:[5],
    isHighlighted:true,additionalLaneInfo:0}]}]};
const decoded = api.decode(raw);
assert.strictEqual(decoded.rows[0].uid,raw.rows[0].uid);
assert.strictEqual(decoded.rows[0].lanes[1].directionToFollow,'RIGHT');
assert.deepStrictEqual(api.decode(decoded),decoded);
for (const mutate of [v=>v.rows[0].uid=18446744073709551615,
  v=>v.rows[0].lanes[0].isHighlighted=1,v=>v.rows[0].lanes[0].otherDirections=[99],
  v=>v.rows[0].lanes[0].additionalLaneInfo=99,v=>v.rows[0].laneMarkers=[99],
  v=>v.rows[0].lanes=Array(33).fill(v.rows[0].lanes[0]),v=>v.carPositionLaneIndex=-1]) {
  const bad=copy(raw);mutate(bad);assert.strictEqual(api.decode(bad),null);
}
const ok=value=>({status:'ok',value});
const report={Guidance:{guidingProvider:ok('CAR_PLAY'),guidanceState:ok('ACTIVE'),
  currentLaneGuiding:ok(decoded)},CarPlayManager:{projectedGuidanceActive:ok(true),
    projectedGuidanceMetadataAvailable:ok(true)}};
const history=api.create();
history.sample(report,0);assert(history.snapshot().value);
history.snapshot().value.rows[0].uid='1';assert.strictEqual(history.snapshot().value.rows[0].uid,raw.rows[0].uid);
history.sample(report,2000);assert.strictEqual(history.snapshot().changedAt,0);
history.tick(8000);assert.strictEqual(history.snapshot().value,null);
history.sample(report,8001);assert.strictEqual(history.snapshot().status,'awaiting-change');
const changed=copy(report);changed.Guidance.currentLaneGuiding.value.rows[0].uid='2';
history.sample(changed,8002);assert(history.snapshot().value);
history.reset();history.sample(changed,8003);assert.strictEqual(history.snapshot().value,null);
const foreign=copy(report);foreign.Guidance.guidingProvider=ok('OTHER');history.sample(foreign,8004);
assert.strictEqual(history.snapshot().value,null);

async function integration() {
  let laneValue=raw, at=0, finish;
  const reader=profile.create(async()=>({init:async()=>{},waitUntilAvailable:async()=>{},shutdown:async()=>{},
    guidanceState:{getValue:async()=>2},guidingProvider:{getValue:async()=>1},
    projectedGuidanceActive:{getValue:async()=>true},projectedGuidanceMetadataAvailable:{getValue:async()=>true},
    currentLaneGuiding:{getValue:async()=>laneValue}}));
  const sample=await reader.sample();assert.deepStrictEqual(sample.Guidance.currentLaneGuiding.value,decoded);
  laneValue={};const invalid=await reader.sample();assert.strictEqual(invalid.Guidance.currentLaneGuiding.status,'unknown');
  const timers=new Map();let first=true;
  const monitor=monitorAPI.create(()=>{},()=>({sample:()=>first?(first=false,Promise.resolve(sample)):
    new Promise(resolve=>{finish=resolve;}),close(){}}),
  {elapsed:()=>at,now:()=>new Date(),setTimeout(fn,ms){timers.set(ms,fn);return ms;},
    clearTimeout(ms){timers.delete(ms);}},()=>({close(){}}));
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  monitor.start();await tick();assert(monitor.rows().lanes.includes('2 lanes, 1 highlighted'));
  assert.strictEqual(monitor.currentLanes().displayAuthorized,false);
  at=2000;timers.get(2000)();await tick();
  at=6001;timers.get(6001)();assert.strictEqual(monitor.currentLanes().value,null);
  monitor.stop();finish(sample);await tick();assert.strictEqual(monitor.currentLanes().value,null);
  assert.strictEqual(profile.manifest()['de.bmw.infotainment.navigation.guiding.Guidance'].attributes.currentLaneGuiding,'r');
  console.log('Typed native lanes, bounds, independent reads, expiry, quarantine and late-result cancellation passed');
}
integration().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={raw};
