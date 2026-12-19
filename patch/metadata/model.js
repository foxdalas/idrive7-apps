// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
var decode=require('./decode').decode;
var STATES=['inactive','route-set','arrived','loading','locating','rerouting','proceed-to-route'];
var TYPES=['no-turn','left','right','straight','u-turn','follow-road','enter-roundabout','exit-roundabout','off-ramp','on-ramp',
  'end-of-navigation','start-route','arrive','keep-left','keep-right','enter-ferry','exit-ferry','change-ferry','start-route-u-turn',
  'roundabout-u-turn','left-at-end','right-at-end','off-ramp-left','off-ramp-right','arrive-left','arrive-right','u-turn-when-possible','end-of-directions'];
for(var i=1;i<=19;i++)TYPES.push('roundabout-exit-'+i);
TYPES=TYPES.concat(['sharp-left','sharp-right','slight-left','slight-right','change-highway','change-highway-left','change-highway-right']);
var UNITS=['km','mi','m','yd','ft'];
function Model(options) {
  var o=options || {};this.silenceMs=o.silenceMs===undefined?3000:o.silenceMs;this.detailMs=o.detailMs===undefined?120000:o.detailMs;
  if(!Number.isInteger(this.silenceMs)||this.silenceMs<100||this.silenceMs>10000||!Number.isInteger(this.detailMs)||this.detailMs<this.silenceMs||this.detailMs>300000)throw new Error('invalid metadata lifetime');
  this.session=null;this.generation=0;this.last=null;this.clock=0;this.clear('no-data');
}
Model.prototype.clear=function(reason){this.active=false;this.route={};this.items=new Map();this.reason=reason;this.generation++;};
Model.prototype.tick=function(now){
  if(!Number.isSafeInteger(now)||now<0||now<this.clock)throw new Error('metadata requires a monotonic clock');
  this.clock=now;
  if(this.last!==null && now-this.last>=this.silenceMs){this.clear('source-silent');this.last=null;}
};
Model.prototype.observe=function(bytes,source,now){
  // Decode before touching state; corrupt input cannot refresh source liveness.
  var event=decode(bytes);
  if(!source || !Number.isInteger(source.pid)||source.pid<2||typeof source.start!=='string'||!/^\d{1,20}$/.test(source.start))throw new Error('authenticated source identity required');
  this.tick(now);var identity=source.pid+':'+source.start;
  if(this.session!==identity){this.clear('source-changed');this.session=identity;}
  this.last=now;
  var f=event.fields,has=Object.prototype.hasOwnProperty;
  function merge(target,fields){Object.keys(fields).forEach(function(k){target[k]={value:fields[k],at:now};});}
  if(event.kind===1) {
    if(has.call(f,'state')) {
      var active=f.state===1;
      if(!active || !this.active)this.clear(STATES[f.state]);
      this.active=active;
    }
    if(this.active) {
      var oldList=this.route.list && this.route.list.value;
      if(has.call(f,'list') && (!oldList || oldList[0]!==f.list[0])) {
        delete this.route.distanceToNextMeters;delete this.route.distanceText;delete this.route.distanceUnits;
      }
      if(f.maneuverCount===0) {
        this.items.clear();this.route={};
        f=Object.assign({},f,{list:[]});
        delete f.distanceToNextMeters;delete f.distanceText;delete f.distanceUnits;
      }
      if(has.call(f,'list')) {
        var retained=new Set(f.list);
        this.items.forEach(function(value,key){if(!retained.has(key))this.items.delete(key);},this);
      }
      merge(this.route,f);this.reason='observing';
    } else if(has.call(f,'state')) merge(this.route,{state:f.state});
  } else if(this.active) {
    var entry=this.items.get(event.index);
    if(!entry) {if(this.items.size>=256)this.items.delete(this.items.keys().next().value);entry={};this.items.set(event.index,entry);}
    merge(entry,f);
  }
  return this.snapshot(now);
};
Model.prototype.disconnect=function(now){this.tick(now);this.clear('disconnected');this.last=null;this.session=null;};
Model.prototype.snapshot=function(now){
  this.tick(now);var self=this;
  function value(obj,key,ttl){var f=obj && obj[key];return f && now-f.at<ttl?f.value:null;}
  function detail(obj,key){return value(obj,key,self.detailMs);}
  var state=this.route.state?this.route.state.value:null,ids=this.active?detail(this.route,'list'):null;
  var current=this.active?value(this.route,'distanceToNextMeters',this.silenceMs):null;
  var result={version:1,source:'carplay-hook',session:this.session,localGeneration:this.generation,
    observedAt:now,active:this.active,routeState:state===null?'unknown':STATES[state],status:this.reason,
    currentRoad:this.active?detail(this.route,'currentRoad'):null,maneuverState:this.active?value(this.route,'maneuverState',this.silenceMs):null,
    reportedCount:this.active?detail(this.route,'maneuverCount'):null,listKnown:!!ids,listMayBeTruncated:!!ids&&ids.length===64,
    maneuvers:[],lanes:null,arrival:null,displayAuthorized:false};
  (ids || []).forEach(function(index,order){
    var entry=self.items.get(index),code=detail(entry,'typeCode'),side=detail(entry,'drivingSideCode'),junction=detail(entry,'junctionCode');
    var unit=detail(entry,'distanceUnits'),text=detail(entry,'distanceText'),angles=detail(entry,'junctionAnglesDegrees');
    result.maneuvers.push({index:index,order:order,known:code!==null,typeCode:code,type:code===null?null:(TYPES[code] || 'unknown'),
      roundaboutExit:code>=28&&code<=46?code-27:null,
      afterRoad:detail(entry,'afterRoad'),description:detail(entry,'description'),
      distanceToManeuverMeters:order===0?current:null,
      distanceBetweenManeuversMeters:detail(entry,'distanceBetweenManeuversMeters'),
      distanceDisplay:text!==null&&unit!==null?{text:text,unit:UNITS[unit]}:null,
      drivingSide:side===null?null:side===0?'right':'left',junction:junction===null?null:junction===0?'intersection':'roundabout',
      exitAngleDegrees:detail(entry,'exitAngleDegrees'),junctionAnglesDegrees:angles?angles.slice():null,
      junctionAnglesMayBeTruncated:!!angles&&angles.length===16});
  });
  var dt=value(this.route,'distanceText',this.silenceMs),du=value(this.route,'distanceUnits',this.silenceMs);
  result.distanceToNextDisplay=this.active&&dt!==null&&du!==null?{text:dt,unit:UNITS[du]}:null;
  return result;
};
module.exports={Model:Model};
