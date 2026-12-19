'use strict';
var assert=require('assert'),decode=require('../patch/metadata/decode').decode,Model=require('../patch/metadata/model').Model;
// Synthetic WOCG producer, following the documented hook field order. Never
// claims to be an iAP2 recording or firmware/transport compatibility proof.
function encode(kind,f,index) {
  var parts=[Buffer.from([87,79,67,71,1,kind,0,0])];
  function num(v,n,signed){var b=Buffer.alloc(n);b[(signed?'writeInt':'writeUInt')+(n*8)+(n===1?'':'LE')](v,0);parts.push(b);}
  function text(s){var b=Buffer.from(s || '');num(b.length,2);parts.push(b);}
  var keys=kind===1?['state','maneuverState','distanceToNextMeters','distanceText','distanceUnits','currentRoad','maneuverCount','list']:
    ['typeCode','afterRoad','description','distanceBetweenManeuversMeters','distanceText','distanceUnits','drivingSideCode','junctionCode','exitAngleDegrees'];
  var mask=0;keys.forEach(function(k,i){if(Object.prototype.hasOwnProperty.call(f,k))mask|=1<<i;});num(mask,2);
  if(kind===1) {
    num(f.state || 0,1);num(f.maneuverState || 0,1);num(f.distanceToNextMeters || 0,4);num(f.distanceUnits || 0,1);num(f.maneuverCount || 0,2);
    text(f.distanceText);text(f.currentRoad);num((f.list || []).length,2);(f.list || []).forEach(function(v){num(v,2);});
  } else {
    num(index,2);num(f.typeCode || 0,1);num(f.drivingSideCode || 0,1);num(f.junctionCode || 0,1);num(f.exitAngleDegrees || 0,2,true);
    num(f.distanceBetweenManeuversMeters || 0,4);num(f.distanceUnits || 0,1);text(f.distanceText);text(f.afterRoad);text(f.description);
    num((f.junctionAnglesDegrees || []).length,1);(f.junctionAnglesDegrees || []).forEach(function(v){num(v,2,true);});
  }
  return Buffer.concat(parts);
}
var identity={pid:123,start:'1000'},m=new Model();
function update(f,t){return m.observe(encode(1,f),identity,t);}
function info(index,f,t){return m.observe(encode(2,f,index),identity,t);}
var s=update({state:1,list:[7,9],maneuverCount:20,distanceToNextMeters:300,distanceText:'0.2',distanceUnits:1,currentRoad:'Calle Uno'},0);
assert.strictEqual(s.maneuvers.length,2);assert.strictEqual(s.maneuvers[0].known,false);
assert.strictEqual(s.maneuvers[0].distanceToManeuverMeters,300);
assert.deepStrictEqual(s.distanceToNextDisplay,{text:'0.2',unit:'mi'});
s=info(7,{typeCode:30,afterRoad:'Calle Dos',description:'Tome la tercera salida',drivingSideCode:0,junctionCode:1,exitAngleDegrees:-90,junctionAnglesDegrees:[-90,0,90],distanceBetweenManeuversMeters:1200},1);
assert.strictEqual(s.maneuvers[0].roundaboutExit,3);assert.strictEqual(s.maneuvers[0].exitAngleDegrees,-90);
assert.strictEqual(s.maneuvers[0].distanceBetweenManeuversMeters,1200);
s.maneuvers[0].junctionAnglesDegrees[0]=999;
assert.strictEqual(m.snapshot(1).maneuvers[0].junctionAnglesDegrees[0],-90,'snapshots cannot mutate stored data');
s=info(9,{typeCode:14,afterRoad:'Дорога',distanceBetweenManeuversMeters:80},2);
assert.strictEqual(s.maneuvers[1].type,'keep-right');assert.strictEqual(s.maneuvers[1].distanceToManeuverMeters,null,'do not add intermediate distances');
s=update({list:[9]},3);assert.strictEqual(s.maneuvers[0].distanceToManeuverMeters,null);assert.strictEqual(s.distanceToNextDisplay,null,'old first-maneuver distance withdrawn');
s=update({distanceToNextMeters:0,distanceText:'0',distanceUnits:2},4);assert.strictEqual(s.maneuvers[0].distanceToManeuverMeters,0);
s=update({state:5},5);assert(!s.active);assert.deepStrictEqual(s.maneuvers,[]);
s=update({state:1,list:[9]},6);assert(!s.maneuvers[0].known,'same index after rerouting must not reuse old instruction');
s=info(9,{typeCode:250,afterRoad:''},7);assert.strictEqual(s.maneuvers[0].type,'unknown');assert.strictEqual(s.maneuvers[0].afterRoad,'');
s=update({maneuverCount:0},8);assert.deepStrictEqual(s.maneuvers,[]);assert.strictEqual(s.listKnown,true);
[0,2,3,4,5,6].forEach(function(state,i){s=update({state:state},9+i);assert(!s.active);assert.deepStrictEqual(s.maneuvers,[]);});
update({state:1,list:[1]},20);info(1,{typeCode:1},21);
s=m.observe(encode(1,{state:1,list:[1]}),{pid:123,start:'1001'},22);assert(!s.maneuvers[0].known,'PID reuse is a new session');
assert.throws(function(){m.snapshot(21);},/monotonic/);
s=m.snapshot(3022);assert(!s.active);assert.strictEqual(s.status,'source-silent');
s=m.observe(encode(2,{typeCode:2},1),{pid:123,start:'1001'},3023);assert(!s.active,'a late detail cannot resurrect a route');
m.disconnect(3024);assert.strictEqual(m.snapshot(3024).session,null);
assert.strictEqual(m.snapshot(3024).displayAuthorized,false);assert.strictEqual(s.lanes,null);assert.strictEqual(s.arrival,null);
var live=new Model({silenceMs:1000,detailMs:2000});
live.observe(encode(1,{state:1,list:[1],distanceToNextMeters:20}),identity,0);
live.observe(encode(2,{typeCode:2},1),identity,1);
live.observe(encode(1,{maneuverState:1}),identity,900);
assert.strictEqual(live.snapshot(1000).maneuvers[0].distanceToManeuverMeters,null,'other fields do not freshen distance');
var before=JSON.stringify(live.snapshot(1000));
assert.throws(function(){live.observe(Buffer.from('bad'),identity,1001);});
assert.strictEqual(JSON.stringify(live.snapshot(1000)),before,'malformed input does not mutate or refresh state');
var valid=encode(2,{typeCode:1,description:'é'},7);
for(var i=0;i<valid.length;i++)assert.throws(function(){decode(valid.slice(0,i));},/WOCG|string/);
assert.throws(function(){decode(Buffer.concat([valid,Buffer.from([0])]));},/trailing/);
assert.throws(function(){decode(encode(1,{list:[1,1]}));},/duplicate/);
assert.throws(function(){decode(encode(1,{state:7}));},/enum/);
assert.throws(function(){decode(encode(2,{drivingSideCode:2},1));},/enum/);
assert.throws(function(){decode(encode(2,{description:'\0'},1));},/UTF/);
var bad=Buffer.from(valid);bad[bad.indexOf(Buffer.from('é'))]=0xff;assert.throws(function(){decode(bad);},/UTF/);
assert.throws(function(){decode(encode(1,{list:Array.from({length:65},function(_,i){return i;})}));},/many/);
console.log('Metadata: complete ordered maneuvers, distinct distance semantics, roundabout geometry, partial updates, expiry, rerouting and malformed input passed');
module.exports={encode:encode};
