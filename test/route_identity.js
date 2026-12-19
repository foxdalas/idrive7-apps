'use strict';
const assert=require('assert');
const routes=require('../apps/foxdalas_dashboard/src/route_identity');
const profile=require('../apps/foxdalas_dashboard/src/navigation_profile');
const tracking=require('../apps/foxdalas_dashboard/src/maneuver_session');
const decode=require('../apps/foxdalas_dashboard/src/maneuvers').decode;
const a={sessionID:4294967295,routeHandle:65535},b={sessionID:4,routeHandle:5};
assert.deepStrictEqual(routes.decode(a),a);
for(const bad of [{sessionID:-1,routeHandle:0},{sessionID:4294967296,routeHandle:0},
  {sessionID:0,routeHandle:65536},{sessionID:'1',routeHandle:1}])assert.strictEqual(routes.decode(bad),null);
assert.strictEqual(routes.window(a,b).status,'changed');
assert.strictEqual(routes.window(a,null).status,'unknown');
const maneuver=Object.assign({source:'bmw-conclusive-dart',attribution:'carplay-flags-correlated'},
  decode({maneuver:{intersection:{uid:'1',unreliable:false,direction:5,
    combinedManeuverType:0,maneuverRestriction:0,formattedDistance:{distance:'250',unit:4}}}}));
const lane={directionToFollow:'RIGHT',otherDirections:[],directionsToFollow:['RIGHT'],isHighlighted:true,additionalLaneInfo:'NONE'};
const lanes={rows:[{uid:'2',unreliable:false,lanes:[lane],laneMarkers:['SOLID','SOLID'],
  recommendedCarPositionLaneIndex:0,bargraphProgress:50}],carPositionLaneIndex:0};
function event(at,route,m=maneuver,l=lanes){return {type:'sample',at,sample:{
  context:['CAR_PLAY','ACTIVE',true,true],maneuver:m,lanes:l,routeWindow:route}};}
const session=tracking.create();const frames=[];
frames.push(session.apply(event(0,routes.window(a,a))));
assert(frames[0].lanes.value);
frames.push(session.apply(event(100,routes.window(a,b),null)));
assert.strictEqual(frames[1].maneuver,null);assert.strictEqual(frames[1].lanes.value,null);
frames.push(session.apply(event(200,routes.window(b,b))));
assert.strictEqual(frames[2].status,'awaiting-change');
assert.strictEqual(frames[2].lanes.status,'awaiting-change');
const next=JSON.parse(JSON.stringify(lanes));next.rows[0].uid='3';
frames.push(session.apply(event(300,routes.window(b,b),Object.assign({},maneuver,{uid:'4'}),next)));
assert(frames[3].maneuver);assert(frames[3].lanes.value);
assert.deepStrictEqual(tracking.replay(session.export()).frames,frames);
assert.strictEqual(JSON.parse(session.export()).version,2);
assert.throws(()=>session.apply(event(400,routes.window(a,b))),/crosses route/);
const legacy=tracking.create();legacy.apply({type:'sample',at:0,sample:{context:['CAR_PLAY','ACTIVE',true,true],maneuver}});
const old=JSON.parse(legacy.export());old.version=1;assert(tracking.replay(JSON.stringify(old)).frames[0].maneuver);
const large=JSON.parse(JSON.stringify(lanes));large.rows=Array(8).fill(large.rows[0]);
large.rows[0].lanes=Array(32).fill(Object.assign({},lane,{otherDirections:Array(10).fill('RIGHT'),directionsToFollow:Array(10).fill('RIGHT')}));
const bounded=tracking.create();for(let i=0;i<256;i++)bounded.apply(event(i,routes.window(a,a),maneuver,large));
assert(Buffer.byteLength(bounded.export())<=1024*1024);
const capture=JSON.parse(bounded.export());assert(capture.events.length<256&&capture.dropped>0);
assert.strictEqual(tracking.replay(bounded.export()).frames.length,capture.events.length);

async function readTest(){
  let sequence=[],current=a,closed=0;
  const reader=profile.create(async(service)=>({init:async()=>{},waitUntilAvailable:async()=>{},shutdown:async()=>{closed++;},
    currentRoute:{getValue:async()=>{sequence.push('route');return current;}},
    conclusiveDart:{getValue:async()=>{sequence.push('dart');current=b;return null;}},
    currentLaneGuiding:{getValue:async()=>{sequence.push('lanes');return lanes;}}
  }),10);
  const report=await reader.sample();
  assert.strictEqual(report.Guidance.routeWindow.status,'changed');
  assert(sequence.indexOf('dart')>sequence.indexOf('route'));
  assert(sequence.lastIndexOf('route')>sequence.indexOf('lanes'));
  assert.strictEqual(tracking.sample(report).maneuver,null);
  reader.close();assert(closed>=2);
  let finish,reads=0;
  const stopped=profile.create(async()=>({init:async()=>{},waitUntilAvailable:async()=>{},shutdown:async()=>{},
    currentRoute:{getValue:()=>new Promise(resolve=>{finish=resolve;})},
    conclusiveDart:{getValue:async()=>{reads++;return null;}}}),10);
  const pending=stopped.sample();await new Promise(r=>setImmediate(r));stopped.close();
  finish(a);await pending;await new Promise(r=>setImmediate(r));assert.strictEqual(reads,0);
  console.log('Route brackets, read cancellation, route-change quarantine, lane replay, v1 compatibility and byte cap passed');
}
readTest().catch(e=>{console.error(e);process.exitCode=1;});
