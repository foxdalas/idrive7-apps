'use strict';
const assert = require('assert');
const fs = require('fs');
const src = '../apps/foxdalas_dashboard/src/';
const map = require(src+'map');
const {guidance} = require(src+'guidance');
const {projected} = require(src+'provider');
const stamp = {epoch:2,source:'carplay',revision:4,observed:100,expires:250};
const link = {stockMap:false,video:true,visible:true,granted:true,maneuver:true,
  epoch:2,observed:100,guidanceActive:true,metadataAvailable:true,
  clusterContent:{epoch:2,observed:100,kind:'map',confirmed:true}};
const data = {
  route:Object.assign({},stamp,{active:true,supported:true,next:3,showLanes:true,currentLaneIndex:7}),
  maneuver:Object.assign({},stamp,{index:3,unit:'m',remaining:350,afterRoad:'C-31 · Centre',
    kind:'exit',laneIndex:7,unreliable:false,combined:false}),
  lanes:Object.assign({},stamp,{forTurn:3,index:7,expires:180,rows:[
    {direction:'straight',recommended:false},{direction:'straight',recommended:false},
    {direction:'right',recommended:true}]})
};
const split = {confirmed:true,geometry:'EXIT_RIGHT_TWO_WAY_FORK_TAKE_RIGHT_LEFT'};
const intersection = {confirmed:true,type:'intersection',exitDegrees:90,otherDegrees:[-70,0,45]};
function draw(kind,junction,compact) {
  return map.cue({kind,junction,meters:350},true,compact).includes('id="junction"');
}
for (const side of ['left','right']) {
  for (const n of ['TWO','THREE'])
    assert(draw(side,{confirmed:true,geometry:n+'_WAY_FORK_TAKE_'+side.toUpperCase()}));
  for (const last of ['LEFT','RIGHT']) {
    const first = side.toUpperCase();
    assert(draw(side,{confirmed:true,geometry:'EXIT_'+first+'_TWO_WAY_FORK_TAKE_'+first+'_'+last}));
  }
}
assert(draw('straight',{confirmed:true,geometry:'THREE_WAY_FORK_TAKE_CENTER'}));
assert(draw('right',intersection));
assert(!draw('left',intersection));
assert(!draw('exit',split,true));
for (const change of [{confirmed:false},{otherDegrees:[90]},{exitDegrees:NaN},
  {exitDegrees:190},{otherDegrees:[0,8]},{geometry:'UNKNOWN'},{otherDegrees:[]}])
  assert(!draw('right',Object.assign({},intersection,change)));
data.maneuver.junction = split;
const prepared = projected(link,{guidanceData:data},90,100);
const turn = guidance(prepared.guidanceData,100).turn;
assert(map.cue(turn,true).includes('id="junction"'));
assert(map.cue(turn,true).includes('id="lane-arrows"'));
assert(!guidance(data,180).turn.lanes);
assert.strictEqual(guidance(data,250),null);
for (const field of ['unreliable','combined']) {
  data.maneuver[field] = true;
  assert(!guidance(data,100).turn.junction);
  data.maneuver[field] = false;
}
link.clusterContent.kind='navigation';
assert(!projected(link,{guidanceData:data},90,100).guidanceData);
if (process.argv[2]) {
  const png = fs.readFileSync(process.argv[2]);
  const input = {fresh:true,mapLive:true,slotLocked:false,bmwGuiding:false,assistView:false,
    stockCue:false,sourceCue:false,phoneGuiding:true,turnFresh:true,bandClear:true,
    safeArea:{x:0,y:0,width:1088,height:480},turn,png};
  const frame = map.compose(input,{guidance:true,night:true});
  assert(frame.guidance);
  for (const veto of [{stockCue:true},{sourceCue:true},{bandClear:false}])
    assert(!map.compose(Object.assign({},input,veto),{guidance:true}).guidance);
  process.stdout.write(frame.svg);
} else console.log('Junction paths, expiry and duplicate suppression OK');
