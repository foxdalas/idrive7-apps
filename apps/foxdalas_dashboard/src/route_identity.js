'use strict';
// 036_010_004 NaviCommonTypes.RouteIdentifier. Zero is retained: no invalid
// sentinel or equivalence to a phone route ID has been established.
function decode(v) {
  if (!v || typeof v!=='object' || Array.isArray(v) || !Number.isInteger(v.sessionID) || v.sessionID < 0 || v.sessionID > 4294967295 ||
      !Number.isInteger(v.routeHandle) || v.routeHandle < 0 || v.routeHandle > 65535) return null;
  return {sessionID:v.sessionID,routeHandle:v.routeHandle};
}
function equal(a,b) { return !!decode(a) && !!decode(b) && a.sessionID === b.sessionID && a.routeHandle === b.routeHandle; }
function window(before,after) {
  before=decode(before);after=decode(after);
  return {status:!before||!after?'unknown':equal(before,after)?'stable':'changed',before,after};
}
function valid(w) {
  return !!w && Object.keys(w).sort().join(',')==='after,before,status' &&
    [w.before,w.after].every(v=>v===null||(decode(v)&&Object.keys(v).sort().join(',')==='routeHandle,sessionID')) &&
    w.status===window(w.before,w.after).status;
}
function row(w) {
  if(!w)return 'Route  /  Unavailable';
  const r=w.after;
  return 'Route  /  '+w.status+(r?'  /  Session '+r.sessionID+' · '+r.routeHandle:'');
}
module.exports={decode,equal,window,valid,row};
