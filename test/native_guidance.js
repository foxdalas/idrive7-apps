'use strict';
const assert=require('assert');
const bridge=require('../apps/foxdalas_dashboard/src/native_guidance');
const normal=require('../apps/foxdalas_dashboard/src/maneuvers');
const Display=require('../apps/foxdalas_dashboard/src/display').Display;
const Dashboard=require('../apps/foxdalas_dashboard/src/controller').Dashboard;
const maneuver=normal.decode({maneuver:{intersection:{uid:'42',unreliable:false,direction:5,
  combinedManeuverType:0,maneuverRestriction:0,detailedGeometry:2,
  formattedDistance:{distance:'250',unit:4}}}});
const nativeRoute={sessionID:12,routeHandle:34};
const routeWindow=require('../apps/foxdalas_dashboard/src/route_identity').window(nativeRoute,nativeRoute);
const observation={maneuver,status:'observed',observedAt:100,epoch:1,routeWindow};
const lanes={status:'observed',observedAt:100,routeWindow,value:{rows:[{uid:'73',unreliable:false,lanes:[
  {directionToFollow:'RIGHT',directionsToFollow:['RIGHT'],otherDirections:[],additionalLaneInfo:'NONE',isHighlighted:true}]}]}};
const binding={nativeRoute,maneuverUid:'42',observationEpoch:1,observedAt:100,epoch:1,revision:1,index:0,
  remainingMeters:250,expires:250,lanes:{rowUid:'73',observedAt:100,expires:200,
    orderConfirmed:true,highlightsConfirmed:true}};
const build=b=>bridge.build(observation,lanes,b,100);
assert.strictEqual(build(null),null);
for(const change of [{maneuverUid:'41'},{observationEpoch:2},{observedAt:99},{remainingMeters:undefined},
  {remainingMeters:NaN},{expires:100},{epoch:0},{nativeRoute:{sessionID:12,routeHandle:35}}]) assert.strictEqual(build(Object.assign({},binding,change)),null);
assert.strictEqual(bridge.build(Object.assign({},observation,{routeWindow:null}),lanes,binding,100),null);
assert.strictEqual(bridge.build(observation,Object.assign({},lanes,{routeWindow:null}),binding,100).lanes,null);
for(const change of [{unreliable:true},{combined:'FIRST'},{direction:'UTURN_RIGHT'}])
  assert.strictEqual(bridge.build(Object.assign({},observation,{maneuver:Object.assign({},maneuver,change)}),lanes,binding,100),null);
assert.strictEqual(bridge.build(observation,lanes,binding,6100),null);
assert.strictEqual(build(Object.assign({},binding,{lanes:Object.assign({},binding.lanes,{rowUid:'42'})})).lanes,null);

let now=100,timer,frame;
const clock={now:()=>now,schedule:(fn,delay)=>(timer={fn,delay}),cancel:()=>{timer=null;}};
const display=new Display(new Dashboard(),f=>{frame=f;},clock,200);
const token=display.connectObserved(1);
// Synthetic PNG envelope: rendering embeds it; no firmware or video decoder runs.
const png=Buffer.alloc(45);Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(png);
png.writeUInt32BE(1088,16);png.writeUInt32BE(480,20);Buffer.from('0000000049454e44ae426082','hex').copy(png,33);
const snapshot={png,fresh:true,mapLive:true,slotLocked:false,bmwGuiding:false,assistView:false,
  phoneGuiding:true,stockCue:false,sourceCue:false,bandClear:true,safeArea:{x:0,y:0,width:1088,height:480},
  guidanceData:build(binding)};
const link={track:'carplay-cluster',epoch:1,observed:100,stockMap:false,video:true,granted:true,
  visible:true,maneuver:true,guidanceActive:true,metadataAvailable:true,
  clusterContent:{epoch:1,observed:100,confirmed:true,kind:'map'}};
display.observe(token,100,link,snapshot);
assert(frame.guidance && frame.svg.includes('id="junction"') && frame.svg.includes('id="lane-arrows"'));
assert(!frame.svg.includes('undefined'));
now=200;timer.fn();assert(frame.guidance && !frame.svg.includes('id="lane-arrows"'));
now=250;timer.fn();assert(frame && !frame.guidance);
now=300;timer.fn();assert.strictEqual(frame,null);
now=301;display.observe(token,301,Object.assign({},link,{observed:301,granted:false}),snapshot);
assert.strictEqual(frame,null);
console.log('Native maneuver/geometry/lane binding -> display SVG; lane/cue/frame expiry and missing association passed');
