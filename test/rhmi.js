'use strict';
// Exercise the local BMW 24.10.2 UI classes only. No runner, bus or network.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const EventEmitter = require('events');
const archive = require('child_process').execFileSync('tar',
  ['-xOf',process.argv[2],'javascript/app.js'], {maxBuffer: 8*1024*1024});
assert.strictEqual(crypto.createHash('sha256').update(archive).digest('hex'),
  '3c6c4543e06b5c1b3ce8e013426513c426d46485b50aa1ef9619658590499385');
const text = archive.toString();
const noop = () => {};
const logger = {getSDKLogger:()=>({debug:noop,info:noop,warn:noop,verbose:noop,error:noop})};
const modules = {570:logger,545:{get:key=>({
  'rhmiUpdateCaching.isEnabled':!!process.env.TEST_CACHE,
  'rhmiUpdateCaching.maxCacheSize':100,
  'rhmiUpdateCaching.maxDelayMs':1000
})[key] || false},637:{buildErrorChecker:()=>noop},
  559:{throw(msg){throw Error(msg);},reject(msg){return Promise.reject(Error(msg));}}};
const context = vm.createContext({process:{env:{}},global:{Promise},Buffer,setTimeout,clearTimeout,setImmediate});
function sdk(id) {
  if (modules[id]) return modules[id];
  const marker = (id===1?'{':',')+id+':[function(require,module,exports){';
  const i = text.indexOf(marker);
  assert(i>=0, 'Unknown SDK dependency '+id);
  const end = text.indexOf('\n},',i);
  const deps = JSON.parse(text.slice(end+3,text.indexOf(']',end)).replace(/:undefined/g,':null'));
  const mod = {exports:{}};
  modules[id] = mod.exports;
  const fn = vm.runInContext('(function(require,module,exports){'+text.slice(i+marker.length,end)+'\n})',context);
  fn(name => {
    if (['events','util','assert','crypto'].includes(name)) return require(name);
    assert(deps[name], 'Missing dependency '+name);
    return sdk(deps[name]);
  },mod,mod.exports);
  return modules[id] = mod.exports;
}

const root = __dirname+'/../apps/foxdalas_dashboard/';
const desc = require(root+'package/rhmiData/application.json').application;
const ui = require(root+'package/rhmiData/uiDescriptions/ID7/uiDescription.json');
const updates = [];
const done = async () => {};
let notify;
const subscription = {subscribe:done};
const lifecycle = [];
const entry = desc.entryPoints[0];
const Registered = sdk(591);
const raw = new EventEmitter();
raw.init = async () => {lifecycle.push('init');};
const tile = new Registered({description:entry,entryPoint:raw,privateEntryPointProxy:{
  init:done, setAvailability:async data => {
    assert.strictEqual(data.uuid,entry.uuid);
    lifecycle.push(data.availability);
  }
}});
let atOpen;
const bus = {openEntryState:async data=>{
    assert.strictEqual(data.entryUuid,entry.uuid);
    atOpen = updates.slice();
    lifecycle.push('open');
    if (process.env.TEST_EXPIRED) throw Error('INVALID_UUID');
  },openState:async()=>{lifecycle.push('fallback');},init:done, waitUntilAvailable:done, initialize:done, mapEntryState:async()=>{lifecycle.push("mapped");},
  applicationState:subscription, applicationStack:subscription, notify:{subscribe:async fn=>{notify=fn;}},
  update:async payload => { updates.push(payload); }};
const qrFiles=[];
const resource = {init:done, getResourceHandle:()=>1,createResourceHandles:async files=>{qrFiles.push(...files);},destroyResourceHandles:done};
const Rhmi = sdk(594);
const rhmi = new Rhmi({uuid:desc.uuid,resourceBundle:resource,stringBundle:resource,
  applicationFilePath:desc.uiDescriptions[0].applicationFilePath,uiDescription:ui,
  destroy:done,shallow:false,rhmiApplicationProxy:bus});
const tick = () => new Promise(resolve=>setImmediate(resolve));
let reads = 0, app, ready = false;
class App extends EventEmitter {
  constructor() {super();app=this;this.rhmiApplication=rhmi;}
  async start() {await rhmi.init();}
  getEntryPoints() {return [tile];}
  getVisibilityData() {return {reason:'TRIGGER_HMI'};}
  async registerActive() {lifecycle.push('active');}
  async initialized() {ready=true;lifecycle.push('ready');}
  async registerHmiVisible() {lifecycle.push('visible');}
  async destroyBundles() {}
}
let receive, streamClosed = 0;
const fake = {buildTypedProxy: async (service,instance) => {
  if (service.endsWith('.ProjectedModeGuiding')) {
    assert.strictEqual(instance,'Main_Instance');
    return {init:done,waitUntilAvailable:done,shutdown:async()=>{streamClosed++;},
      get videoStatus() { throw Error('Unsupported videoStatus'); },
      streamCommandChanged:{subscribe:async fn=>{receive=fn;return 0;},unsubscribe:done}};
  }
  const proxy = {init:done,waitUntilAvailable:done,shutdown:done};
  const values = {guidanceState:2,guidingProvider:1,visualizationInKombiNonNaviEnabled:false,
    currentRoute:{sessionID:12,routeHandle:34},
    projectedGuidanceActive:true,projectedGuidanceMetadataAvailable:true,
    conclusiveDart:{maneuver:{intersection:{uid:'42',unreliable:false,direction:5,
      combinedManeuverType:0,maneuverRestriction:0,detailedGeometry:2,formattedDistance:{distance:'250',unit:4}}}},
    currentLaneGuiding:{carPositionLaneIndex:0,rows:[{uid:'73',unreliable:false,
      recommendedCarPositionLaneIndex:0,bargraphProgress:50,laneMarkers:[1,1],
      lanes:[{directionToFollow:5,directionsToFollow:[5],otherDirections:[],
        isHighlighted:true,additionalLaneInfo:0}]}]}};
  for (const key of Object.keys(values))
    proxy[key] = {getValue:async()=>{reads++;return values[key];}};
  return proxy;
}};
const patchRequests=[];
let desired=false;
const controlPeer={createConnection(){
  const s=new EventEmitter();s.destroy=()=>{};s.setTimeout=()=>{};
  s.write=text=>{
    const q=JSON.parse(text);patchRequests.push(q.cmd);
    if(q.cmd==='enable')desired=true;
    if(q.cmd==='disable')desired=false;
    setImmediate(()=>s.emit('data',Buffer.from(JSON.stringify({version:1,ok:true,actual:'stock',
      enabled:desired,ready:true,canEnable:!desired,canDisable:desired,pending:desired,reason:'test',
      video:{available:true,pid:42,frameId:'100',frameAgeMs:50,state:'shown',target:'map',bmwRoute:false}})+'\n')));
  };
  setImmediate(()=>s.emit('connect'));return s;
}};
let savedCapture=null,saveFails=false;
function load(name) {
  if(['fs','path','os','crypto','zlib'].includes(name))return require(name);
  if(name==='./log_share.js')return {create:render=>{let url=null;return {save:async()=>{url='http://172.16.222.97:8476/'+'a'.repeat(32)+'/';render();},stop:async()=>{url=null;render();},url:()=>url,text:()=>url||'Sharing stopped'};}};
  if(name==='./capture_save.js')return {save(text){if(saveFails)throw Error('Storage unavailable');savedCapture=JSON.parse(text);return '/tmp/test-dashboard/session.json';}};
  if(name==='net')return controlPeer;
  if (name==='oap-sdk/src/core/OnlineApp.js') return App;
  if (name==='oap-sdk/src/someip/someipBuilders') return fake;
  const mod = {exports:{}};
  const body = fs.readFileSync(root+'src/'+name,'utf8');
  new Function('require','module','exports',body)(load,mod,mod.exports);
  return mod.exports;
}
async function test() {
  load('./dashboard.js');
  await tick();
  assert(ready,'RHMI startup');
  const expected = ['init','mapped','VISIBLE_ENABLED','active','ready','open'];
  if (process.env.TEST_EXPIRED) expected.push('fallback');
  expected.push('visible');
  assert.deepStrictEqual(lifecycle,expected);
  assert.strictEqual(reads,9);
  const initial = new Set(), labels = {};
  for (const packet of atOpen) for (const item of packet.updatePackage) {
    const change = item.dataModelUpdate;
    if (!change) continue;
    for (const row of change.dataModel) {
      if (row.has(4)) initial.add(change.componentId);
      if (row.has(0)) labels[change.componentId] = row.get(0).stringUtf8Value;
    }
  }
  for (const id of Object.keys(ui.containers['1'].components)) {
    assert(initial.has(Number(id)), 'Missing initial resource for '+id+' before open');
    if(id!=='27')assert(labels[id], 'Missing text for '+id+' before open');
  }
  assert.strictEqual(labels[10],'Dashboard 0.1.16');
  function output() {
    return require('util').inspect(updates,{depth:10,maxArrayLength:null});
  }
  assert(output().includes('CAR PLAY'));
  assert(output().includes('Maneuver  /  RIGHT  /  250 METER'));
  assert(output().includes('Route  /  stable  /  Session 12'));
  assert.strictEqual(savedCapture,null);
  rhmi.getByName('saveCapture').emit('action');await tick();await tick();
  assert.strictEqual(savedCapture.version,2);
  for(let n=0;n<8&&qrFiles.length===0;n++)await tick();
  assert(qrFiles.length>0,'QR image resource registered with BMW SDK');
  assert.strictEqual(fs.readFileSync(qrFiles[0]).toString('hex',0,8),'89504e470d0a1a0a');
  assert(savedCapture.events.some(e=>e.sample&&e.sample.lanes&&e.sample.routeWindow.status==='stable'));
  assert(output().includes('Saved  /  /tmp/test-dashboard/session.json'));
  saveFails=true;rhmi.getByName('saveCapture').emit('action');await tick();await tick();
  assert(output().includes('Save failed  /  Storage unavailable'));
  assert(output().includes('Geometry  /  TWO_WAY_FORK_TAKE_RIGHT'));
  assert(output().includes('1 rows, 1 lanes, 1 highlighted'));
  await tick();await tick();
  rhmi.getByName('patchEnable').emit('action');await tick();await tick();
  assert(patchRequests.includes('enable'));
  for(let i=0;i<10 && !output().includes('Restart head unit to apply');i++)await tick();
  assert(output().includes('Restart head unit to apply'));
  rhmi.getByName('patchDisable').emit('action');await tick();await tick();
  assert(patchRequests.includes('disable'));
  assert(output().includes('Patch  /  Disabled'));
  assert(output().includes('Native video  /  shown  /  Frame 100'));
  assert(output().includes('Video  /  unknown  /  Listening'));
  receive({streamCommand:{requestStream:{config:{renderSize:{horizontalSize:1088,verticalSize:480}}}}});
  await tick();
  assert(output().includes('1088x480'));
  app.emit('changeVisibility',{visible:false});
  await tick();
  assert.strictEqual(streamClosed,1);
  app.emit('changeVisibility',{visible:true,sourceUuid:entry.uuid});
  await tick();
  assert.strictEqual(reads,18);
  app.emit('shutdown');
  await tick();
  assert.strictEqual(streamClosed,2);
  console.log('SDK 24.10.2 auto-start, stream updates and hide/resume passed');
}
test().catch(error=>{if (app) app.emit('shutdown');console.error(error);process.exitCode=1;});
