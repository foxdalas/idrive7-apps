'use strict';

// Diagnostic use of the application's cue renderer. No display grant, map frame,
// KOMBI message or OEM scene mutation is produced by this module.
function create({session, maneuvers, routes, nativeGuidance, guidance, map}) {
  function render(frame, now, binding, settings = {}) {
    const empty = status => ({status, svg:null, vehicleDisplayAuthorized:false, oemBinding:'unverified'});
    if (!frame || !frame.maneuver) return empty('no-observation');
    if (!binding) return empty('binding-required');
    const data = nativeGuidance.build(frame, frame.lanes, binding, now);
    if (!data) return empty('binding-rejected');
    const result = guidance.guidance(data, now);
    if (!result) return empty('unsupported-guidance');
    const art = map.cue(result.turn, settings.night !== false, settings.compact === true);
    if (!art) return empty('unsupported-cue');
    // Crop around the application's own cue band. These are map-local pixels,
    // not a placement on the physical cluster or the static OEM screenshot.
    const {cx, cy, halfWidth, halfHeight} = map.band;
    const viewBox = [cx-halfWidth-20, cy-halfHeight-12, (halfWidth+20)*2, (halfHeight+12)*2].join(' ');
    return {status:'visible', svg:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${art}</svg>`,
      turn:result.turn, hasLanes:art.includes('id="lane-arrows"'), hasGeometry:art.includes('id="junction"'),
      vehicleDisplayAuthorized:false, oemBinding:'unverified'};
  }

  function demo() {
    const nativeRoute = {sessionID:12, routeHandle:34}, routeWindow = routes.window(nativeRoute, nativeRoute);
    const lane = (direction, highlighted) => ({directionToFollow:direction, directionsToFollow:[direction],
      otherDirections:[], additionalLaneInfo:'NONE', isHighlighted:highlighted});
    const sample = (at, uid, meters, left) => ({type:'sample', at, sample:{
      context:['CAR_PLAY','ACTIVE',true,true], routeWindow,
      maneuver:Object.assign({source:'bmw-conclusive-dart', attribution:'carplay-flags-correlated'},
        maneuvers.decode({maneuver:{intersection:{uid, unreliable:false, direction:left?2:5,
          combinedManeuverType:0, maneuverRestriction:0, detailedGeometry:left?1:2,
          formattedDistance:{distance:String(meters), unit:4}}}})),
      lanes:{carPositionLaneIndex:0, rows:[{uid:left?'102':'101', unreliable:false,
        lanes:left?[lane('LEFT',true),lane('STRAIGHT_ON',false),lane('STRAIGHT_ON',false)]:
          [lane('STRAIGHT_ON',false),lane('STRAIGHT_ON',false),lane('RIGHT',true)],
        laneMarkers:['SOLID','DASHED','DASHED','SOLID'], recommendedCarPositionLaneIndex:left?0:2, bargraphProgress:50}]}
    }});
    const journal = {version:2, dropped:0, events:[sample(0,'1',250,false), {type:'tick',at:2000},
      sample(2500,'1',100,false), sample(3500,'2',80,true), {type:'tick',at:9500}, {type:'reset',at:10000}]};
    const frames = session.replay(JSON.stringify(journal)).frames;
    let binding = null;
    // These are authored fixture measurements/associations, never inferred from an imported journal.
    const meters = {0:250, 2500:100, 3500:80};
    const bindings = frames.map((frame, i) => {
      const event = journal.events[i];
      if (event.type === 'sample') binding = {nativeRoute, maneuverUid:frame.maneuver.uid,
        observationEpoch:frame.epoch, observedAt:event.at, epoch:1, revision:1, index:event.at===3500?1:0,
        remainingMeters:meters[event.at], expires:event.at+6000,
        lanes:{rowUid:event.at===3500?'102':'101', observedAt:event.at,
          expires:event.at===0?1500:event.at+6000, orderConfirmed:true, highlightsConfirmed:true}};
      return event.type === 'reset' ? null : JSON.parse(JSON.stringify(binding));
    });
    return {journal, bindings};
  }

  return {render, demo};
}

function validateBindings(value, recordingSha256, frameCount) {
  if (!value || Object.keys(value).sort().join(',') !== 'bindings,kind,recordingSha256,version' ||
      value.version !== 1 || value.kind !== 'offline-render-bindings' ||
      !/^[0-9a-f]{64}$/.test(value.recordingSha256) || value.recordingSha256 !== recordingSha256 ||
      !Array.isArray(value.bindings) || value.bindings.length !== frameCount || frameCount > 256 ||
      value.bindings.some(b => b !== null && (typeof b !== 'object' || Array.isArray(b))))
    throw Error('Привязка не соответствует загруженной записи');
  // The actual native_guidance module validates each supplied association at render time.
  return JSON.parse(JSON.stringify(value.bindings));
}

module.exports = {create, validateBindings};
