'use strict';
const assert = require('assert');
const tracking = require('../apps/foxdalas_dashboard/src/maneuver_session');
const decode = require('../apps/foxdalas_dashboard/src/maneuvers').decode;
function maneuver(id = '1', distance = '250') {
  return Object.assign({source:'bmw-conclusive-dart',attribution:'carplay-flags-correlated'},
    decode({maneuver:{intersection:{uid:id,unreliable:false,direction:5,detailedGeometry:2,
      combinedManeuverType:0,maneuverRestriction:0,formattedDistance:{distance,unit:4}}}}));
}
function event(at, m = maneuver(), context = ['CAR_PLAY','ACTIVE',true,true]) {
  return {type:'sample',at,sample:{context,maneuver:m}};
}
const s = tracking.create(), expected = [];
function apply(e) {const result=s.apply(e);expected.push(result);return result;}
let r = apply(event(0));
assert.strictEqual(r.changedAt,0);
assert.strictEqual(r.sourceFreshness,'unverified');
r = apply(event(2000));
assert.strictEqual(r.changedAt,0);
assert.strictEqual(r.observedAt,2000);
assert.strictEqual(r.status,'unchanged');
r = apply(event(4000,maneuver('1','200')));
assert.strictEqual(r.changedAt,4000);
assert.strictEqual(r.epoch,1);
r = apply({type:'tick',at:10000});
assert.strictEqual(r.status,'read-expired');
assert.strictEqual(r.maneuver,null);
r = apply(event(10001,maneuver('1','200')));
assert.strictEqual(r.status,'awaiting-change');
r = apply(event(11000,maneuver('2','200')));
assert(r.maneuver);
r = apply(event(12000,null,['CAR_PLAY','CALCULATING_ROUTE',true,true]));
assert.strictEqual(r.maneuver,null);
r = apply(event(13000,maneuver('2','200')));
assert.strictEqual(r.status,'awaiting-change');
r = apply(event(14000,maneuver('3')));
assert(r.maneuver);
apply({type:'reset',at:15000});
r = apply(event(16000,maneuver('3')));
assert.strictEqual(r.status,'awaiting-change');
r = apply(event(17000,maneuver('4')));
assert(r.maneuver);
r.maneuver.direction='LEFT';
expected[expected.length-1]=s.snapshot();
assert.strictEqual(s.snapshot().maneuver.direction,'RIGHT');
assert.deepStrictEqual(tracking.replay(s.export()),{truncated:false,frames:expected});
assert.throws(()=>s.apply(event(100)),/backwards/);
assert.throws(()=>tracking.replay('x'.repeat(1024*1024+1)),/large/);
assert.throws(()=>tracking.replay('{'),SyntaxError);
const invalid = event(18000);
invalid.sample.maneuver.direction='INVENTED';
assert.throws(()=>s.apply(invalid),/metadata/);
invalid.sample.maneuver.direction='RIGHT';
invalid.sample.context[0]='ANDROID_AUTO';
assert.throws(()=>s.apply(invalid),/identity/);
const full = tracking.create();
for(let i=0;i<300;i++) full.apply(event(i));
const log=JSON.parse(full.export());
assert.strictEqual(log.events.length,256);
assert.strictEqual(log.dropped,44);
assert.strictEqual(log.events[0].at,0);
assert.strictEqual(tracking.replay(full.export()).truncated,true);
assert.strictEqual(tracking.replay(full.export()).frames.length,256);
console.log('Observation/change clocks, gaps, quarantine, reset, geometry, bounded export and exact replay passed');

// A fresh read with identical content never moves changedAt, even at the same millisecond.
const sameTime = tracking.create();
sameTime.apply(event(0));
assert.strictEqual(sameTime.apply(event(0)).status,'unchanged');
