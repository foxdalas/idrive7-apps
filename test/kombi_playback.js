'use strict';
const assert=require('assert');
const root='../apps/foxdalas_dashboard/src/';
const deps={session:require(root+'maneuver_session'),maneuvers:require(root+'maneuvers'),routes:require(root+'route_identity'),
  nativeGuidance:require(root+'native_guidance'),guidance:require(root+'guidance'),map:require(root+'map')};
const moduleAPI=require('../tools/kombi-lab/playback'),api=moduleAPI.create(deps);
const demo=api.demo(),frames=deps.session.replay(JSON.stringify(demo.journal)).frames;
const before=JSON.stringify({demo,frames});
for(let i=0;i<frames.length;i++){
  const at=demo.journal.events[i].at,frame=frames[i],binding=demo.bindings[i];
  const result=api.render(frame,at,binding);
  assert.strictEqual(result.vehicleDisplayAuthorized,false);assert.strictEqual(result.oemBinding,'unverified');
  const data=deps.nativeGuidance.build(frame,frame.lanes,binding,at);
  if(data){
    const expected=deps.guidance.guidance(data,at);
    assert.deepStrictEqual(result.turn,expected.turn);
    assert(result.svg.includes(deps.map.cue(expected.turn,true,false)));
  }else assert.strictEqual(result.svg,null);
}
assert(api.render(frames[0],1499,demo.bindings[0]).hasLanes);
assert.strictEqual(api.render(frames[0],1500,demo.bindings[0]).hasLanes,false);
assert.strictEqual(api.render(frames[0],6000,demo.bindings[0]).svg,null);
assert.strictEqual(api.render(frames[0],0,null).status,'binding-required');
assert.strictEqual(api.render(frames[0],0,{...demo.bindings[0],remainingMeters:null}).status,'binding-rejected');
assert.strictEqual(api.render(frames[0],0,{...demo.bindings[0],nativeRoute:{sessionID:12,routeHandle:35}}).svg,null);
const wrongLane={...demo.bindings[0],lanes:{...demo.bindings[0].lanes,rowUid:'999'}};
assert.strictEqual(api.render(frames[0],0,wrongLane).hasLanes,false);
assert.strictEqual(api.render(frames[0],0,demo.bindings[0],{compact:true}).hasLanes,false);
assert.strictEqual(api.render(frames[3],3500,demo.bindings[3]).turn.kind,'left');
assert.strictEqual(JSON.stringify({demo,frames}),before);
const digest='a'.repeat(64),value={version:1,kind:'offline-render-bindings',recordingSha256:digest,bindings:demo.bindings};
const copy=moduleAPI.validateBindings(value,digest,frames.length);copy[0].remainingMeters=999;
assert.strictEqual(demo.bindings[0].remainingMeters,250);
for(const bad of [{...value,recordingSha256:'b'.repeat(64)},{...value,version:2},{...value,bindings:[]},{...value,extra:true}])
  assert.throws(()=>moduleAPI.validateBindings(bad,digest,frames.length));
console.log('Production cue parity, independent lane/cue expiry, missing and mismatched bindings, route identity, compact mode and immutability passed');
