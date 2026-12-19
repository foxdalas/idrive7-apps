'use strict';

const maneuvers = require('./maneuvers.js');
const routes = require('./route_identity.js');
const laneAPI = require('./lanes.js');
const MAX_EVENTS = 256;
const MAX_BYTES = 1024 * 1024;
const READ_TTL = 6000;
function signal(field) {
  return field && field.status === 'ok' ? field.value : null;
}
function sample(report) {
  const g = report && report.Guidance || {}, c = report && report.CarPlayManager || {};
  return {context:[signal(g.guidingProvider),signal(g.guidanceState),
    signal(c.projectedGuidanceActive),signal(c.projectedGuidanceMetadataAvailable)],
    routeWindow:routes.valid(g.routeWindow)?g.routeWindow:null,
    lanes:laneAPI.decode(signal(g.currentLaneGuiding)),
    maneuver:g.routeWindow&&g.routeWindow.status==='changed'?null:maneuvers.current(report)};
}
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function equivalent(a,b) {
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&equivalent(a[k],b[k]));
}

// Observation time is monotonic. A changed getter value is not proof of source freshness.
function create() {
  let lastAt = 0, epoch = 0, observedAt = null, changedAt = null, lastKey = null;
  let context = null, current = null, blockedKey = null, status = 'unavailable';
  let events = [], dropped = 0, bytes = 0, full = false, routeWindow = null;
  const laneHistory=laneAPI.create();
  function invalidate(reason) {
    if (lastKey !== null) blockedKey = lastKey;
    current = null;
    observedAt = null;
    status = reason;
  }
  function apply(event, record = true) {
    validateEvent(event);
    if (event.at < lastAt) throw new Error('Observation clock moved backwards');
    lastAt = event.at;
    if (record) {
      const size=Buffer.byteLength(JSON.stringify(event),'utf8')+1;
      if (!full && events.length < MAX_EVENTS && bytes+size<MAX_BYTES-256) {events.push(copy(event));bytes+=size;}
      else {full=true;dropped++;}
    }
    if (event.type === 'reset') {
      epoch++;
      context = null;
      routeWindow=null;laneHistory.reset();
      invalidate('stopped');
    } else if (event.type === 'tick') {
      laneHistory.tick(event.at);
      if (observedAt !== null && event.at - observedAt >= READ_TTL) invalidate('read-expired');
    } else {
      routeWindow=event.sample.routeWindow||null;
      const nextContext = JSON.stringify([event.sample.context,routeWindow]);
      if (context !== nextContext) {
        epoch++;
        if (context !== null) invalidate('context-changed');
        context = nextContext;
      }
      if (observedAt !== null && event.at - observedAt >= READ_TTL) invalidate('read-expired');
      const c=event.sample.context,ok=value=>({status:'ok',value});
      laneHistory.sample({Guidance:{guidingProvider:ok(c[0]),guidanceState:ok(c[1]),routeWindow,
        currentLaneGuiding:ok(event.sample.lanes||null)},CarPlayManager:{
          projectedGuidanceActive:ok(c[2]),projectedGuidanceMetadataAvailable:ok(c[3])}},event.at);
      const m = event.sample.maneuver;
      if (!m) invalidate('unavailable');
      else {
        const key = JSON.stringify(m);
        observedAt = event.at;
        if (key === blockedKey) {
          current = null;
          status = 'awaiting-change';
        } else {
          blockedKey = null;
          const changed = key !== lastKey;
          if (changed) changedAt = event.at;
          lastKey = key;
          current = copy(m);
          status = changed ? 'observed' : 'unchanged';
        }
      }
    }
    return snapshot();
  }
  function snapshot() {
    return {epoch,status,observedAt,changedAt,sourceFreshness:'unverified',
      routeWindow:routeWindow&&copy(routeWindow),lanes:laneHistory.snapshot(),maneuver:current && copy(current)};
  }
  return {apply,snapshot,export:() => JSON.stringify({version:2,dropped,events})};
}

function validateEvent(e) {
  if (!e || !Number.isSafeInteger(e.at) || e.at < 0 || !['sample','tick','reset'].includes(e.type))
    throw new Error('Invalid diagnostic event');
  if (Object.keys(e).sort().join(',') !== (e.type === 'sample' ? 'at,sample,type' : 'at,type'))
    throw new Error('Unknown event fields');
  if (e.type !== 'sample') return;
  const s = e.sample;
  if (!s || !['context,maneuver','context,lanes,maneuver,routeWindow'].includes(Object.keys(s).sort().join(',')) || !Array.isArray(s.context) ||
      s.context.length !== 4 || ![null,'NONE','CAR_PLAY','ANDROID_AUTO','CAR_LIFE','OTHER'].includes(s.context[0]) ||
      ![null,'INACTIVE','CALCULATING_ROUTE','ACTIVE'].includes(s.context[1]) ||
      !s.context.slice(2).every(v=>v === null || typeof v === 'boolean')) throw new Error('Invalid context');
  if ('routeWindow' in s && s.routeWindow!==null && !routes.valid(s.routeWindow))throw new Error('Invalid route window');
  if (s.routeWindow&&s.routeWindow.status==='changed'&&s.maneuver!==null)throw new Error('Maneuver crosses route change');
  if ('lanes' in s && s.lanes!==null) {
    const clean=laneAPI.decode(s.lanes);
    if(!clean||!equivalent(clean,s.lanes))throw new Error('Invalid normalized lanes');
  }
  const m = s.maneuver;
  if (m === null) return;
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('Invalid maneuver');
  const keys = ['source','attribution','kind','uid','unreliable','direction','exitNumber','exitAngle',
    'detailedGeometry','driveDirection','combined','restriction','distanceText','distanceUnit','description','displayAuthorized'];
  if (Object.keys(m).sort().join(',') !== keys.sort().join(',') ||
      m.source !== 'bmw-conclusive-dart' || m.attribution !== 'carplay-flags-correlated' ||
      m.unreliable !== false || m.displayAuthorized !== false ||
      !['intersection','branch','roundabout'].includes(m.kind) ||
      s.context.join(',') !== 'CAR_PLAY,ACTIVE,true,true') throw new Error('Invalid maneuver identity');
  for (const k of keys) {
    const v = m[k];
    if (v !== null && !['string','number','boolean'].includes(typeof v)) throw new Error('Invalid metadata');
    if (typeof v === 'string' && (v.length > 256 || /[\x00-\x1f\x7f]/.test(v))) throw new Error('Invalid text');
    if (typeof v === 'number' && (!Number.isInteger(v) || v < 0 || v > 360)) throw new Error('Invalid numeric metadata');
  }
  // Re-use the native normalizer to enforce exactly its output domain.
  const panel = {uid:m.uid,unreliable:false,direction:m.direction,branchType:m.direction,
    exitNumber:m.exitNumber,exitAngle:m.exitAngle,driveDirection:m.driveDirection,
    detailedGeometry:m.detailedGeometry,
    combinedManeuverType:m.combined,maneuverRestriction:m.restriction,
    formattedDistance:{distance:m.distanceText,unit:m.distanceUnit},
    description:{elements:m.description === null ? [] : [{text:m.description}]}};
  const normalized = maneuvers.decode({maneuver:{[m.kind]:panel}});
  for (const k of Object.keys(normalized)) if (normalized[k] !== m[k]) throw new Error('Invalid normalized metadata');
}
function replay(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text,'utf8') > MAX_BYTES) throw new Error('Journal too large');
  const log = JSON.parse(text);
  if (!log || ![1,2].includes(log.version) || !Number.isSafeInteger(log.dropped) || log.dropped < 0 ||
      !Array.isArray(log.events) || log.events.length > MAX_EVENTS ||
      Object.keys(log).sort().join(',') !== 'dropped,events,version') throw new Error('Invalid journal');
  const session = create();
  const frames = log.events.map(e=>{
    if(log.version===1&&e.type==='sample'&&e.sample&&Object.keys(e.sample).sort().join(',')!=='context,maneuver')throw new Error('Version 1 has no route/lane capture');
    return session.apply(e,false);
  });
  return {truncated:log.dropped > 0,frames};
}
module.exports = {create,sample,replay,READ_TTL};
