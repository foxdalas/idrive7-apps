'use strict';

const sdk = require('oap-sdk/src/core/OnlineApp.js');
const OnlineApp = sdk.OnlineApp || sdk.default || sdk;
const Dashboard = require('./controller.js').Dashboard;
const entry = '9dd69532-24c1-43cc-a2c7-bc5f8eeafdea';
const app = new OnlineApp();
const model = new Dashboard();
const monitor = require('./monitor.js').create(refresh);
const patchControl = require('./patch_control.js').create(refresh);
let hidden = false;
let display = null;
let captureMessage='Save and share diagnostics';
const sharing=require('./log_share.js').create(refresh);
const shareQr=require('./share_qr.js').create();

// Bound explicitly by the host. A missing provider keeps the page offline.
function attach(sink, clock, lifetime, plan) {
  if (closed) throw new Error('Dashboard has shut down');
  const renderer = plan === undefined ? model : model.withRenderPlan(plan);
  const Display = require('./display.js').Display;
  let status;
  const next = new Display(renderer, frame => {
    sink(frame);
    if (mapped && !closed && display.last !== status) {
      status = display.last;
      refresh();
    }
  }, clock, lifetime);
  if (display) display.close();
  display = next;
  return display;
}
// The preview provider reads the sample selected on the RHMI page.
function currentSample() {
  return require('./controller.js').examples[model.index];
}
function previewSettings() {
  return Object.assign({}, display && !display.closed ? display.model.settings : model.settings);
}
async function readNavigationStatus(proxies, timeoutMs) {
  if (closed) throw new Error('Dashboard has shut down');
  const result = await require('./navigation_status.js').readNavigationStatus(proxies, timeoutMs);
  if (closed) throw new Error('Dashboard has shut down');
  return result;
}
module.exports = {attach, currentSample, previewSettings, readNavigationStatus, currentManeuver:monitor.currentManeuver,
  currentLanes:monitor.currentLanes,
  navigationTime:monitor.now,
  pipelineStatus:patchControl.pipeline,
  nativeGuidance:binding => require('./native_guidance.js').build(
    monitor.maneuverStatus(),monitor.currentLanes(),binding,monitor.now()),
  maneuverStatus:monitor.maneuverStatus, exportDiagnostics:monitor.exportDiagnostics};
let closed = false;
let pending = false;
let mapped = false;
let updates = Promise.resolve();

function report(error) {
  console.error('Dashboard', error && error.message || 'Operation failed');
}

let home, opening;
function open() {
  if (closed || hidden) return;
  if (!mapped) { pending = true; return; }
  if (opening) return opening;
  opening = Promise.resolve().then(async () => {
    if (closed) return;
    try {
      await app.rhmiApplication.openEntryState(entry);
    } catch (error) {
      if (closed || !/INVALID_UUID/.test(String(error && error.message || error))) throw error;
      await app.rhmiApplication.openState(home);
    }
    if (!closed && !hidden) { monitor.start(); patchControl.start(); }
    if (!closed && app.registerHmiVisible) await app.registerHmiVisible();
  }).catch(report).then(() => { opening = null; });
  return opening;
}

let sent = {};
function refresh() {
  updates = updates.then(async () => {
    if (closed) return;
    const rows = Object.assign({heading: 'Dashboard 0.1.16'}, monitor.rows(),
      {patchStatus:patchControl.text(),nativeVideo:patchControl.videoText(),patchEnable:'Enable patch',patchDisable:'Disable patch',saveCapture:captureMessage,shareAddress:sharing.text(),stopSharing:'Stop sharing'});
    for (const pair of [['patchEnable',patchControl.canEnable()],['patchDisable',patchControl.canDisable()]]) {
      const button=app.rhmiApplication.getByName(pair[0]);
      if(button.setEnabled) await button.setEnabled(pair[1]);
    }
    const delivered = {};
    await Promise.all(Object.keys(rows).map(async key => {
      if (closed || sent[key] === rows[key]) return;
      try {
        await app.rhmiApplication.getByName(key).setValue(0, 'Text', rows[key], 'Text');
        delivered[key] = rows[key];
      } catch (error) {
        report(error);
      }
    }));
    if (!closed && app.rhmiApplication.flush) await app.rhmiApplication.flush();
    if(!closed&&sharing.url()!==null)await shareQr.show(app.rhmiApplication,sharing.url());
    else if(!closed&&mapped)await shareQr.show(app.rhmiApplication,null);
    Object.assign(sent, delivered);
  }).catch(report);
  return updates;
}

async function start() {
  app.on('entryPointExecute', id => {
    if (id === entry) { hidden = false; open(); }
  });
  app.on('changeVisibility', data => {
    if (closed || !data) return;
    if (data.visible === false) {
      hidden = true;
      monitor.stop(); patchControl.stop();
      if (mapped) refresh();
    }
    if (data.visible === true) {
      hidden = false;
      if (mapped) { sent = {}; monitor.start(); patchControl.start(); refresh(); }
    }
    if (data.visible === false && app.unregisterHmiVisible)
      Promise.resolve().then(() => !closed && app.unregisterHmiVisible()).catch(report);
    if (data.visible === true && data.sourceUuid === entry) open();
  });
  app.on('error', report);
  app.on('shutdown', () => {
    if (closed) return;
    closed = true;
    monitor.stop(); patchControl.stop();
    try {
      if (display) display.close();
    } catch (error) {
      report(error);
    }
    // A shutdown listener takes over bundle cleanup in OnlineApp 24.10.2.
    sharing.stop();
    updates.then(async () => {await shareQr.close(app.rhmiApplication);await app.destroyBundles();}).catch(report);
  });
  await app.start();
  if (closed) return;
  const ui = app.rhmiApplication;
  if (!ui) return app.initialized();
  const visibility = app.getVisibilityData && app.getVisibilityData();
  const reason = (visibility && visibility.reason) || app.startReason;
  const foreground = ['ENTRY_POINT', 'BOOKMARK', 'LUM', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'].includes(reason);
  const tile = app.getEntryPoints().find(item => item.getDescription().uuid === entry);
  if (!tile) throw new Error('Dashboard entry point was not supplied');
  await tile.init();
  if (closed) return;
  home = ui.getByName('DashboardHome');
  if (!home || !Number.isInteger(home.getId())) throw new Error('Missing DashboardHome state');
  ui.getByName('patchEnable').on('action',()=>patchControl.enable());
  ui.getByName('patchDisable').on('action',()=>patchControl.disable());
  ui.getByName('stopSharing').on('action',()=>sharing.stop());
  ui.getByName('saveCapture').on('action',async()=>{
    if(closed||hidden)return;
    try{const capture=monitor.exportDiagnostics();captureMessage='Saved  /  '+require('./capture_save.js').save(capture);await sharing.save(capture);}
    catch(error){captureMessage='Save failed  /  '+String(error.message||error).slice(0,120);}
    refresh();
  });
  await ui.mapEntryState(entry, home);
  if (closed) return;
  await tile.setAvailability('ENABLED');
  if (closed) return;
  if (pending || foreground) await app.registerActive();
  if (closed) return;
  await app.initialized();
  if (closed) return;
  // Initialize the widget models before opening, even on a cold tile launch.
  try {
    await home.updateResources();
  } catch (error) {
    report(error);
  }
  if (closed) return;
  await refresh();
  if (closed) return;
  mapped = true;
  if (pending || foreground) await open();
}

start().catch(report);
