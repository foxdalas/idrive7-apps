'use strict';
const assert = require('assert');
const api = require('../apps/foxdalas_dashboard/src/maneuvers');
const profile = require('../apps/foxdalas_dashboard/src/navigation_profile');
const monitorAPI = require('../apps/foxdalas_dashboard/src/monitor');
const manifest = require('../apps/foxdalas_dashboard/package/manifest.json');
const turn = {uid:'18446744073709551615',unreliable:false,direction:5,
  combinedManeuverType:0,maneuverRestriction:0,detailedGeometry:2,
  formattedDistance:{distance:'250',unit:4,rawDistance:0.25},
  description:{elements:[{text:'Main Street'},{icon:1}]}};
const dart = {maneuver:{intersection:turn}};
const decoded = api.decode(dart);
assert.strictEqual(decoded.uid,turn.uid);
assert.strictEqual(decoded.direction,'RIGHT');
assert.strictEqual(decoded.detailedGeometry,'TWO_WAY_FORK_TAKE_RIGHT');
assert.strictEqual(decoded.distanceUnit,'METER');
assert.strictEqual(decoded.description,'Main Street');
assert(!('distanceMeters' in decoded));
assert.strictEqual(api.decode({maneuver:{intersection:turn,branch:turn}}),null);
assert.strictEqual(api.decode({maneuver:{intersection:{}}}),null);
assert.strictEqual(api.decode({maneuver:{intersection:Object.assign({},turn,{uid:18446744073709551615})}}).uid,null);
const round = api.decode({maneuver:{roundabout:Object.assign({},turn,{exitNumber:3,exitAngle:180,driveDirection:2})}});
assert(api.row(round).includes('Roundabout exit 3'));
assert.strictEqual(round.driveDirection,'RIGHT');
assert.strictEqual(api.decode({maneuver:{branch:Object.assign({},turn,{branchType:10})}}).direction,'FORK_RIGHT');
const tick = () => new Promise(resolve=>setImmediate(resolve));
async function test() {
  let value = dart, active = true, available = true, state = 2, reads = 0, shutdowns = 0;
  const attr = fn => ({getValue:async()=>fn()});
  const reader = profile.create(async()=>({
    init:async()=>{},waitUntilAvailable:async()=>{},shutdown:async()=>{shutdowns++;},
    guidanceState:attr(()=>state),guidingProvider:attr(()=>1),
    visualizationInKombiNonNaviEnabled:attr(()=>false),
    projectedGuidanceActive:attr(()=>active),projectedGuidanceMetadataAvailable:attr(()=>available),
    conclusiveDart:attr(()=>{reads++;return value;})
  }));
  let next;
  const clock = {now:()=>new Date(),setTimeout(fn){next=fn;return 1;},clearTimeout(){next=null;}};
  const monitor = monitorAPI.create(()=>{},()=>reader,clock,()=>({close(){}}));
  monitor.start();await tick();
  assert(monitor.rows().previous.includes('RIGHT  /  250 METER'));
  assert.strictEqual(monitor.currentManeuver().displayAuthorized,false);
  monitor.currentManeuver().direction='LEFT';
  assert.strictEqual(monitor.currentManeuver().direction,'RIGHT');
  async function poll(){next();await tick();}
  value={maneuver:{intersection:Object.assign({},turn,{unreliable:true})}};
  await poll();assert.strictEqual(monitor.currentManeuver(),null);
  value=dart;state=1;await poll();assert.strictEqual(monitor.currentManeuver(),null);
  state=2;available=false;await poll();assert.strictEqual(monitor.currentManeuver(),null);
  available=true;await poll();assert.strictEqual(monitor.currentManeuver(),null);
  assert.strictEqual(monitor.maneuverStatus().status,'awaiting-change');
  value={maneuver:{intersection:Object.assign({},turn,{uid:'43'})}};
  await poll();assert(monitor.currentManeuver());
  active=false;await poll();assert.strictEqual(monitor.currentManeuver(),null);
  active=true;value=null;await poll();assert.strictEqual(monitor.currentManeuver(),null);
  value={maneuver:{intersection:Object.assign({},turn,{uid:'44'})}};
  await poll();assert(monitor.currentManeuver());
  monitor.stop();assert.strictEqual(monitor.currentManeuver(),null);
  assert(reads>=8 && shutdowns>=16);
  assert(JSON.stringify(manifest).includes('"conclusiveDart":"r"'));
  console.log('Native getter -> normalized metadata -> monitor row; route loss, unreliable data and shutdown passed');
}
test().catch(e=>{console.error(e);process.exitCode=1;});

async function expiryTest() {
  const timers = new Map();
  let at=0, finish;
  const ok=value=>({status:'ok',value});
  const report={Guidance:{guidingProvider:ok('CAR_PLAY'),guidanceState:ok('ACTIVE'),
    conclusiveDart:ok(decoded)},CarPlayManager:{projectedGuidanceActive:ok(true),
    projectedGuidanceMetadataAvailable:ok(true)}};
  let first=true;
  const clock={now:()=>new Date(),elapsed:()=>at,
    setTimeout(fn,ms){timers.set(ms,fn);return ms;},clearTimeout(ms){timers.delete(ms);}};
  const m=monitorAPI.create(()=>{},()=>({sample:()=>first ? (first=false,Promise.resolve(report)) :
    new Promise(resolve=>{finish=resolve;}),close(){}}),clock,()=>({close(){}}));
  m.start();await tick();assert(m.currentManeuver());
  at=2000;timers.get(2000)();await tick();
  at=6001;timers.get(6001)();assert.strictEqual(m.currentManeuver(),null);
  assert.strictEqual(m.maneuverStatus().status,'read-expired');
  m.stop();finish(report);await tick();
  assert.strictEqual(m.currentManeuver(),null);
  assert.strictEqual(m.maneuverStatus().status,'stopped');
  const replay=require('../apps/foxdalas_dashboard/src/maneuver_session').replay(m.exportDiagnostics());
  assert.strictEqual(replay.frames[replay.frames.length-1].status,'stopped');
  console.log('Stalled read expires in monitor; late completion cannot revive hidden session');
}
expiryTest().catch(e=>{console.error(e);process.exitCode=1;});
