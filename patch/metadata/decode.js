// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// WOCG v1, as emitted by the pinned Cinemo hook. Numeric distances are metres;
// the separate unit codes apply only to the phone's display strings.
function decode(b) {
  if(!Buffer.isBuffer(b) || b.length<8 || b.length>4096 || b.toString('ascii',0,4)!=='WOCG' || b[4]!==1 || b[6] || b[7])
    throw new Error('invalid WOCG header');
  var at=8;
  function read(n,method) {if(at+n>b.length)throw new Error('truncated WOCG');var v=b[method](at);at+=n;return v;}
  function u8(){return read(1,'readUInt8');}function u16(){return read(2,'readUInt16LE');}
  function i16(){return read(2,'readInt16LE');}function u32(){return read(4,'readUInt32LE');}
  function text(){var n=u16();if(n>255 || at+n>b.length)throw new Error('invalid WOCG string');
    var bytes=b.slice(at,at+n),s=bytes.toString('utf8');at+=n;
    if(!Buffer.from(s,'utf8').equals(bytes) || s.indexOf('\0')>=0)throw new Error('invalid UTF-8 string');return s;}
  var kind=b[5], mask=u16(), fields={}, n, i;
  function take(bit,key,value){if(mask & (1<<bit))fields[key]=value;}
  if(kind===1) {
    if(mask & ~255)throw new Error('unknown update fields');
    take(0,'state',u8());take(1,'maneuverState',u8());take(2,'distanceToNextMeters',u32());
    take(4,'distanceUnits',u8());take(6,'maneuverCount',u16());
    take(3,'distanceText',text());take(5,'currentRoad',text());
    n=u16();if(n>64)throw new Error('too many maneuvers');
    var list=[];for(i=0;i<n;i++)list.push(u16());
    if(n && !(mask & 128))throw new Error('list without presence flag');
    if(new Set(list).size!==list.length)throw new Error('duplicate maneuver index');
    take(7,'list',list);
    if(fields.state>6 || fields.maneuverState>3 || fields.distanceUnits>4)throw new Error('invalid update enum');
  } else if(kind===2) {
    if(mask & ~511)throw new Error('unknown maneuver fields');
    var index=u16();take(0,'typeCode',u8());take(6,'drivingSideCode',u8());take(7,'junctionCode',u8());
    take(8,'exitAngleDegrees',i16());take(3,'distanceBetweenManeuversMeters',u32());take(5,'distanceUnits',u8());
    take(4,'distanceText',text());take(1,'afterRoad',text());take(2,'description',text());
    n=u8();if(n>16)throw new Error('too many junction angles');
    var angles=[];for(i=0;i<n;i++)angles.push(i16());
    // v1 has no presence bit for the angle vector: an empty vector cannot
    // distinguish absent data from an explicit clear. Do not retain old angles.
    fields.junctionAnglesDegrees=n?angles:null;
    if(fields.drivingSideCode>1 || fields.junctionCode>1 || fields.distanceUnits>4)throw new Error('invalid maneuver enum');
  } else throw new Error('unsupported WOCG kind');
  if(at!==b.length)throw new Error('trailing WOCG bytes');
  return {kind:kind,index:index,fields:fields};
}
module.exports={decode:decode};
