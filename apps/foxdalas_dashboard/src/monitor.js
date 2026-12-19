'use strict';

const profile = require('./navigation_profile.js');
const maneuvers = require('./maneuvers.js');
const tracking = require('./maneuver_session.js');
const stream = require('./stream.js');
const lanes = require('./lanes.js');

function create(render, open = profile.open, clock = {setTimeout, clearTimeout, now:() => new Date()},
                listen = stream.listen) {
  const history = tracking.create();
  const origin = process.hrtime();
  const elapsed = () => {
    if (clock.elapsed) return clock.elapsed();
    const t = process.hrtime(origin);
    return Math.floor(t[0] * 1000 + t[1] / 1e6);
  };
  let session, count = 0, command, size;
  const time = () => clock.now().toTimeString().slice(0,8);

  function stop() {
    const s = session;
    if (!s) return;
    history.apply({type:'reset',at:elapsed()});
    session = null;
    clock.clearTimeout(s.expiry);
    clock.clearTimeout(s.next);
    clock.clearTimeout(s.retry);
    if (s.reader) s.reader.close();
    if (s.stream) s.stream.close();
  }

  function connect(s) {
    if (session !== s) return;
    s.stream = listen(text => {
      if (session !== s) return;
      if (text.startsWith('Video ')) s.video = text.slice(6);
      else if (text === 'Listening' || text === 'Subscription failed') s.subscription = text;
      else if (text === 'Service unavailable') {
        s.video = '?';
        s.subscription = 'Unavailable';
        s.retry = clock.setTimeout(()=>connect(s),10000);
      } else {
        command = time() + '  ' + text.split(' ')[0];
        if (/^(Request|Resize) /.test(text)) size = time() + '  ' + text.slice(text.indexOf(' ')+1);
      }
      render();
    });
  }

  async function read(s) {
    let report;
    try {
      if (!s.reader) s.reader = open();
      report = await s.reader.sample();
    } catch (_) {}
    if (session !== s) return;
    const rows = profile.rows(report || {});
    history.apply({type:'sample',at:elapsed(),sample:tracking.sample(report)});
    clock.clearTimeout(s.expiry);
    s.expiry = clock.setTimeout(() => {
      if (session !== s) return;
      history.apply({type:'tick',at:elapsed()});
      render();
    },tracking.READ_TTL + 1);
    s.source = rows.sourceStatus ? rows.sourceStatus.replace(/^Snapshot  \/  /,'') : 'Unavailable';
    s.flags = rows.result.replace(/^Phone /,'Projected ');
    s.stamp = time() + '  /  #' + (++count);
    s.next = clock.setTimeout(()=>read(s),2000);
    render();
  }

  function start() {
    if (session) return;
    const s = session = {subscription:'Connecting'};
    connect(s);
    read(s);
    render();
  }

  function rows() {
    const s = session || {};
    const observed=history.snapshot();
    return {
      sourceStatus:'Navigation  /  ' + (s.source || 'Waiting'),
      flags:s.flags || 'Projected  -  /  Metadata  -  /  Non-navi  -',
      video:'Video  /  ' + (s.video || '-') + '  /  ' + (s.subscription || 'Waiting'),
      command:'Last command  /  ' + (command || '-'),
      size:'Last requested size  /  ' + (size || '-'),
      previous:maneuvers.row(session && observed.maneuver) +
        (session ? '  /  ' + observed.status : ''),
      geometry:'Geometry  /  ' + ((session && observed.maneuver || {}).detailedGeometry || 'Unavailable'),
      lanes:lanes.row(observed.lanes),
      route:require('./route_identity.js').row(observed.routeWindow),
      updated:'Last read  /  ' + (s.stamp || '-')
    };
  }
  return {start, stop, rows, now:elapsed, currentManeuver:() => session ? history.snapshot().maneuver : null,
    currentLanes:()=>history.snapshot().lanes,
    maneuverStatus:history.snapshot, exportDiagnostics:history.export};
}
module.exports = {create};
