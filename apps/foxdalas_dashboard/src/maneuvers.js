'use strict';

// Read-only BMW ConclusiveDart. This is not a display grant or a route queue.
const turns = ['NONE','STRAIGHT_ON','LEFT','SLIGHT_LEFT','HARD_LEFT','RIGHT',
  'SLIGHT_RIGHT','HARD_RIGHT','UTURN_RIGHT','UTURN_LEFT'];
const branches = [null,'BRANCH_LEFT','BRANCH_RIGHT','HIGHWAY_IN_LEFT','HIGHWAY_IN_RIGHT',
  'HIGHWAY_IN_STRAIGHT','HIGHWAY_OUT_LEFT','HIGHWAY_OUT_RIGHT','HIGHWAY_OUT_STRAIGHT',
  'FORK_LEFT','FORK_RIGHT','TRIPLE_FORK_LEFT','TRIPLE_FORK_RIGHT','TRIPLE_FORK_STRAIGHT',
  'OVERPASS','UNDERPASS'];
// 036_010_004 GuidingTypes.ManeuverGeometry; no inferred angle mapping.
const geometries = [null, "TWO_WAY_FORK_TAKE_LEFT", "TWO_WAY_FORK_TAKE_RIGHT", "THREE_WAY_FORK_TAKE_LEFT", "THREE_WAY_FORK_TAKE_CENTER", "THREE_WAY_FORK_TAKE_RIGHT", "EXIT_LEFT_TAKE_LEFT", "EXIT_LEFT_TAKE_RIGHT", "EXIT_RIGHT_TAKE_LEFT", "EXIT_RIGHT_TAKE_RIGHT", "EXIT_LEFT_TWO_WAY_FORK_TAKE_LEFT_LEFT", "EXIT_LEFT_TWO_WAY_FORK_TAKE_LEFT_RIGHT", "EXIT_RIGHT_TWO_WAY_FORK_TAKE_RIGHT_LEFT", "EXIT_RIGHT_TWO_WAY_FORK_TAKE_RIGHT_RIGHT", "TWO_WAY_FORK_OVERPASS_LEFT_TAKE_LEFT", "TWO_WAY_FORK_OVERPASS_LEFT_TAKE_RIGHT", "TWO_WAY_FORK_OVERPASS_RIGHT_TAKE_LEFT", "TWO_WAY_FORK_OVERPASS_RIGHT_TAKE_RIGHT", "TWO_WAY_FORK_UNDERPASS_LEFT_TAKE_LEFT", "TWO_WAY_FORK_UNDERPASS_LEFT_TAKE_RIGHT", "TWO_WAY_FORK_UNDERPASS_RIGHT_TAKE_LEFT", "TWO_WAY_FORK_UNDERPASS_RIGHT_TAKE_RIGHT", "TWO_WAY_FORK_OVERPASS_LEFT_UNDERPASS_RIGHT_TAKE_LEFT", "TWO_WAY_FORK_OVERPASS_LEFT_UNDERPASS_RIGHT_TAKE_RIGHT", "TWO_WAY_FORK_UNDERPASS_LEFT_OVERPASS_RIGHT_TAKE_LEFT", "TWO_WAY_FORK_UNDERPASS_LEFT_OVERPASS_RIGHT_TAKE_RIGHT", "THREE_WAY_FORK_OVERPASS_CENTER_TAKE_LEFT", "THREE_WAY_FORK_OVERPASS_CENTER_TAKE_CENTER", "THREE_WAY_FORK_OVERPASS_CENTER_TAKE_RIGHT", "THREE_WAY_FORK_UNDERPASS_CENTER_TAKE_LEFT", "THREE_WAY_FORK_UNDERPASS_CENTER_TAKE_CENTER", "THREE_WAY_FORK_UNDERPASS_CENTER_TAKE_RIGHT"];
const units = ['NONE','KM','MILE_UK','MILE_US','METER','YARD','FEET'];
const combined = ['SINGLE','FIRST','MIDDLE','LAST'];
const restrictions = ['NONE','PEDESTRIAN_ZONE','RESTRICTED_AREA'];
function label(values, value) {
  return Number.isInteger(value) ? values[value] || null : values.indexOf(value) >= 0 ? value : null;
}
function text(value) {
  return typeof value === 'string' && value.length <= 256 && !/[\x00-\x1f\x7f]/.test(value) ? value : null;
}
function uid(value) {
  if (Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,19})$/.test(value)) return null;
  return value.length < 20 || value <= '18446744073709551615' ? value : null;
}
function decode(dart) {
  const union = dart && dart.maneuver;
  if (!union || typeof union !== 'object' || Object.keys(union).length !== 1) return null;
  const kind = Object.keys(union)[0], panel = union[kind];
  if (!['intersection','branch','roundabout'].includes(kind) || !panel || typeof panel !== 'object') return null;
  if (typeof panel.unreliable !== 'boolean') return null;
  const distance = panel.formattedDistance || {};
  const description = panel.description && panel.description.elements;
  const words = Array.isArray(description) && description.length <= 32 ? description.map(e =>
    e && Object.keys(e).length === 1 && text(e.text)).filter(Boolean) : [];
  return {
    kind, uid:uid(panel.uid), unreliable:panel.unreliable,
    detailedGeometry:kind === 'roundabout' ? null : label(geometries,panel.detailedGeometry),
    direction:kind === 'intersection' ? label(turns,panel.direction) :
      kind === 'branch' ? label(branches,panel.branchType) : null,
    exitNumber:kind === 'roundabout' && Number.isInteger(panel.exitNumber) &&
      panel.exitNumber > 0 && panel.exitNumber <= 255 ? panel.exitNumber : null,
    exitAngle:kind === 'roundabout' && Number.isInteger(panel.exitAngle) &&
      panel.exitAngle >= 0 && panel.exitAngle <= 360 ? panel.exitAngle : null,
    driveDirection:kind === 'roundabout' ? label([null,'LEFT','RIGHT'],panel.driveDirection) : null,
    combined:label(combined,panel.combinedManeuverType),
    restriction:label(restrictions,panel.maneuverRestriction),
    distanceText:text(distance.distance), distanceUnit:label(units,distance.unit),
    // rawDistance has no verified unit: deliberately do not turn it into meters.
    description:words.join(' ').slice(0,256) || null,
    displayAuthorized:false
  };
}
function current(report) {
  const g = report && report.Guidance, c = report && report.CarPlayManager;
  const is = (field,value) => field && field.status === 'ok' && field.value === value;
  if (!g || !c || !is(g.guidingProvider,'CAR_PLAY') || !is(g.guidanceState,'ACTIVE') ||
      !is(c.projectedGuidanceActive,true) || !is(c.projectedGuidanceMetadataAvailable,true)) return null;
  const dart = g.conclusiveDart;
  if (!dart || dart.status !== 'ok' || dart.value.unreliable) return null;
  return Object.assign({source:'bmw-conclusive-dart', attribution:'carplay-flags-correlated'},dart.value);
}
function row(m) {
  if (!m) return 'Maneuver  /  Unavailable';
  const name = m.kind === 'roundabout' ? 'Roundabout' + (m.exitNumber === null ? '' : ' exit ' + m.exitNumber) :
    (m.direction || m.kind).replace(/_/g,' ');
  const distance = m.distanceText !== null && m.distanceUnit && m.distanceUnit !== 'NONE' ?
    '  /  ' + m.distanceText + ' ' + m.distanceUnit : '';
  return 'Maneuver  /  ' + name + distance + (m.combined && m.combined !== 'SINGLE' ? '  /  ' + m.combined : '');
}
module.exports = {decode,current,row};
