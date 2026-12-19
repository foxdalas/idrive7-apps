'use strict';

// 036_010_004 GuidingTypes.CurrentLaneGuiding. Indices are retained, not
// interpreted as maneuver associations or proof of physical lane order.
const directions = ['NONE','STRAIGHT_ON','LEFT','SLIGHT_LEFT','HARD_LEFT','RIGHT',
  'SLIGHT_RIGHT','HARD_RIGHT','UTURN_RIGHT','UTURN_LEFT'];
const extras = ['NONE','ELLIPSIS','BUS','HOV','SCOOTER','BIKE','TOLL_ETC',
  'TOLL_CASH','TOLL_ETC_CASH','BLOCKED'];
const copy = v => JSON.parse(JSON.stringify(v));
const byte = n => Number.isInteger(n) && n >= 0 && n <= 255;
function label(values, v) {
  return Number.isInteger(v) ? values[v] || null : values.indexOf(v) >= 0 ? v : null;
}
function uid(v) {
  if (Number.isSafeInteger(v) && v >= 0) return String(v);
  return typeof v === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(v) &&
    (v.length < 20 || v <= '18446744073709551615') ? v : null;
}
function decode(value) {
  if (!value || !Array.isArray(value.rows) || value.rows.length > 8 ||
      !byte(value.carPositionLaneIndex)) return null;
  const rows = [];
  for (const row of value.rows) {
    if (!row || uid(row.uid) === null || typeof row.unreliable !== 'boolean' ||
        !byte(row.recommendedCarPositionLaneIndex) || !byte(row.bargraphProgress) ||
        !Array.isArray(row.lanes) || row.lanes.length > 32 ||
        !Array.isArray(row.laneMarkers) || row.laneMarkers.length > 33) return null;
    const markers = row.laneMarkers.map(v => label([null,'SOLID','DASHED'],v));
    if (markers.some(v => v === null)) return null;
    const lanes = [];
    for (const lane of row.lanes) {
      if (!lane || typeof lane.isHighlighted !== 'boolean') return null;
      const directionToFollow = label(directions,lane.directionToFollow);
      const additionalLaneInfo = label(extras,lane.additionalLaneInfo);
      const arrays = [lane.otherDirections,lane.directionsToFollow];
      if (!directionToFollow || !additionalLaneInfo || arrays.some(a =>
        !Array.isArray(a) || a.length > 10 || a.some(v => !label(directions,v)))) return null;
      lanes.push({directionToFollow,additionalLaneInfo,isHighlighted:lane.isHighlighted,
        otherDirections:lane.otherDirections.map(v=>label(directions,v)),
        directionsToFollow:lane.directionsToFollow.map(v=>label(directions,v))});
    }
    rows.push({uid:uid(row.uid),unreliable:row.unreliable,lanes,laneMarkers:markers,
      recommendedCarPositionLaneIndex:row.recommendedCarPositionLaneIndex,
      bargraphProgress:row.bargraphProgress});
  }
  return {rows,carPositionLaneIndex:value.carPositionLaneIndex};
}

// Diagnostic observations only. An identical cached reply after a gap stays
// withdrawn until content changes. Getter reads never authorize an overlay.
function create() {
  let value = null, lastKey = null, blocked = null, context = null;
  let routeWindow=null;
  let observedAt = null, changedAt = null, status = 'unavailable';
  function clear(reason) {
    if (lastKey !== null) blocked = lastKey;
    value = null; observedAt = null; status = reason;
  }
  function tick(at) {
    if (observedAt !== null && at - observedAt >= 6000) clear('read-expired');
  }
  function sample(report, at) {
    tick(at);
    const g = report && report.Guidance || {}, c = report && report.CarPlayManager || {};
    const signal = f => f && f.status === 'ok' ? f.value : null;
    const signals=[signal(g.guidingProvider),signal(g.guidanceState),
      signal(c.projectedGuidanceActive),signal(c.projectedGuidanceMetadataAvailable)];
    routeWindow=require('./route_identity.js').valid(g.routeWindow)?copy(g.routeWindow):null;
    const next = JSON.stringify([signals,routeWindow]);
    if (context !== null && next !== context) clear('context-changed');
    context = next;
    const field = g.currentLaneGuiding;
    if(routeWindow&&routeWindow.status==='changed')return clear('route-changed-during-read');
    if (JSON.stringify(signals) !== '["CAR_PLAY","ACTIVE",true,true]' || !field || field.status !== 'ok')
      return clear('unavailable');
    const clean = decode(field.value);
    if (!clean || !clean.rows.length) return clear('unavailable');
    const key = JSON.stringify(clean);
    observedAt = at;
    if (key === blocked) { value = null; status = 'awaiting-change'; return; }
    blocked = null;
    if (key !== lastKey) changedAt = at;
    status = key === lastKey ? 'unchanged' : 'observed';
    lastKey = key; value = clean;
  }
  function snapshot() {
    return {value:value && copy(value),observedAt,changedAt,status,
      routeWindow:routeWindow&&copy(routeWindow),
      sourceFreshness:'unverified',maneuverAssociation:'unverified',displayAuthorized:false};
  }
  return {sample,tick,snapshot,reset:()=>{clear('stopped');context=null;routeWindow=null;}};
}
function row(snapshot) {
  const view = snapshot.value;
  if (!view) return 'Lanes  /  ' + snapshot.status;
  const total = view.rows.reduce((n,r)=>n+r.lanes.length,0);
  const highlighted = view.rows.reduce((n,r)=>n+r.lanes.filter(l=>l.isHighlighted).length,0);
  return 'Lanes  /  ' + view.rows.length + ' rows, ' + total + ' lanes, ' + highlighted +
    ' highlighted  /  ' + (view.rows.some(r=>r.unreliable) ? 'Unreliable' : 'Unverified');
}
module.exports = {decode,create,row};
