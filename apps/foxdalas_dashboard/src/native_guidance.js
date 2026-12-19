'use strict';

// Connect native diagnostic snapshots to the existing renderer contract.
// The display host must independently correlate a route and distance: OAP
// getters do not provide that correlation, and rawDistance has unknown units.
const kinds = {STRAIGHT_ON:'straight',LEFT:'left',RIGHT:'right',
  BRANCH_LEFT:'left',BRANCH_RIGHT:'right',HIGHWAY_IN_LEFT:'left',HIGHWAY_IN_RIGHT:'right',
  HIGHWAY_IN_STRAIGHT:'straight',HIGHWAY_OUT_LEFT:'left',HIGHWAY_OUT_RIGHT:'exit',
  HIGHWAY_OUT_STRAIGHT:'straight',FORK_LEFT:'left',FORK_RIGHT:'right',
  TRIPLE_FORK_LEFT:'left',TRIPLE_FORK_RIGHT:'right',TRIPLE_FORK_STRAIGHT:'straight'};
const routes=require('./route_identity.js');
function build(observation, laneObservation, binding, now) {
  const m = observation && observation.maneuver, b = binding;
  if (!m || !b || !Number.isSafeInteger(now) || now < 0 ||
      !routes.valid(observation.routeWindow)||observation.routeWindow.status!=='stable'||
      !routes.equal(observation.routeWindow.after,b.nativeRoute)||
      !['observed','unchanged'].includes(observation.status) ||
      m.unreliable !== false || m.combined !== 'SINGLE' || m.restriction !== 'NONE' ||
      typeof m.uid !== 'string' || b.maneuverUid !== m.uid ||
      b.observedAt !== observation.observedAt || b.observationEpoch !== observation.epoch ||
      !Number.isSafeInteger(b.observedAt) || b.observedAt < 0 || b.observedAt > now ||
      now - b.observedAt >= 6000 || !Number.isSafeInteger(b.expires) || b.expires <= now ||
      !Number.isSafeInteger(b.epoch) || b.epoch < 1 ||
      !Number.isSafeInteger(b.revision) || b.revision < 0 ||
      !Number.isSafeInteger(b.index) || b.index < 0 ||
      !Number.isInteger(b.remainingMeters) || b.remainingMeters < 0 || b.remainingMeters > 999000)
    return null;
  // Unsupported slight/hard/U-turn cues are not silently reduced to 90 degrees.
  const kind = m.kind === 'roundabout' ? null : kinds[m.direction];
  if (!kind) return null;
  const expires = Math.min(b.expires,b.observedAt+6000);
  const identity = {source:'carplay',epoch:b.epoch,revision:b.revision,
    observed:b.observedAt,expires};
  const route = Object.assign({},identity,{active:true,supported:true,next:b.index,showLanes:false});
  const maneuver = Object.assign({},identity,{index:b.index,kind,unit:'m',remaining:b.remainingMeters,
    unreliable:false,combined:false});
  if (m.detailedGeometry) maneuver.junction = {confirmed:true,geometry:m.detailedGeometry};
  // Descriptions are not asserted to be road names. Lane event uid is not a
  // maneuver uid; the host names the specific row it independently associated.
  let lanes = null;
  const l = b.lanes, view = laneObservation && laneObservation.value;
  if (l && view && routes.valid(laneObservation.routeWindow)&&laneObservation.routeWindow.status==='stable'&&
      routes.equal(laneObservation.routeWindow.after,b.nativeRoute)&&
      ['observed','unchanged'].includes(laneObservation.status) &&
      l.observedAt === laneObservation.observedAt && Number.isSafeInteger(l.observedAt) &&
      l.observedAt >= 0 && l.observedAt <= now && now-l.observedAt < 6000 &&
      Number.isSafeInteger(l.expires) && l.expires > now &&
      l.orderConfirmed === true && l.highlightsConfirmed === true) {
    const matches = view.rows.filter(r=>r.uid === l.rowUid);
    if (matches.length === 1 && matches[0].unreliable === false) {
      route.showLanes = true; route.currentLaneIndex = 0; maneuver.laneIndex = 0;
      lanes = Object.assign({},identity,{observed:l.observedAt,
        expires:Math.min(expires,l.expires,l.observedAt+6000),forTurn:b.index,index:0,
        orderConfirmed:true,highlightsConfirmed:true,
        currentLaneGuiding:{rows:[JSON.parse(JSON.stringify(matches[0]))]}});
    }
  }
  return {route,maneuver,lanes};
}
module.exports = {build};
