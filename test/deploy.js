'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const deploy=require('../patch/deploy');
const scratch=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-deploy-')));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function mkdir(p){if(!fs.existsSync(p)){mkdir(path.dirname(p));fs.mkdirSync(p);}}
function put(p,b){mkdir(path.dirname(p));fs.writeFileSync(p,b);}
function erase(p){fs.readdirSync(p).forEach(n=>{const f=path.join(p,n);if(fs.lstatSync(f).isDirectory())erase(f);else fs.unlinkSync(f);});fs.rmdirSync(p);}
const c={uid:1001,gid:1001,uiGid:1002};let count=0;
function fixture(){
  const top=path.join(scratch,String(++count)),root=path.join(top,'unit'),bundle=path.join(top,'bundle');
  mkdir(root);mkdir(bundle);mkdir(path.join(root,'proc'));
  const m={format:1,root:deploy.ROOT,presentation:'renderer',built:true,stockPreload:'',artifacts:{},referenceSha256:hash('stock')};
  const names=['libcarplay-research.so','waze-on-cluster','activation.wocplan','activation.env','activation.json',
    'control/state.js','control/observe.js','control/daemon.js','control/video.js','arm.js','elf.js','deploy.js','ready.js',
    'carplay.service.conf','carplay-research-control.service','carplay-research-prepare.service','carplay-research-video.service',
    'decoder.conf','cluster-render','cluster-render-idrive7','cluster-render.conf','cluster-render.service','cluster-render.socket'];
  names.forEach(n=>{const b=n==='activation.env'?'LD_PRELOAD='+deploy.ROOT+'/libcarplay-research.so\n':'fixture '+n;put(path.join(bundle,n),b);m.artifacts[n]=hash(b);});
  m.planSha256=m.artifacts['activation.wocplan'];m.environmentSha256=m.artifacts['activation.env'];m.activationJsonSha256=m.artifacts['activation.json'];
  put(path.join(bundle,'manifest.json'),JSON.stringify(m));put(path.join(root,'usr/bin/carplay'),'stock');
  put(path.join(root,'etc/passwd'),'carplay:x:1001:1001::/:/bin/false\n');
  put(path.join(root,'etc/group'),'tm_oap_app:x:1002:\n');
  put(path.join(root,'etc/systemd/system/carplay.service'),'original service');
  put(path.join(root,'etc/systemd/system/carplay.service.d/10-stock.conf'),'original drop-in');
  return {root,bundle,m};
}
try {
  let f=fixture();
  const p=deploy.plan(f.bundle,f.root,c);assert.strictEqual(p.enabled,false);
  assert(!fs.existsSync(path.join(f.root,deploy.ROOT)));
  assert(deploy.install(f.bundle,f.root,c).installed);
  const installed=path.join(f.root,deploy.ROOT);
  assert.strictEqual(fs.statSync(installed).mode&511,493);
  assert.strictEqual(fs.statSync(path.join(installed,'control.json')).mode&511,384);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(installed,'control-state.json'))).enabled,false);
  assert(!fs.existsSync(path.join(installed,'trial.ticket')));
  assert.throws(()=>deploy.install(f.bundle,f.root,c),/Existing research/);
  assert(deploy.remove(f.root).removed);
  assert.strictEqual(fs.readFileSync(path.join(f.root,'etc/systemd/system/carplay.service'),'utf8'),'original service');
  assert.strictEqual(fs.readFileSync(path.join(f.root,'etc/systemd/system/carplay.service.d/10-stock.conf'),'utf8'),'original drop-in');
  f=fixture();put(path.join(f.root,'usr/bin/carplay'),'different');assert.throws(()=>deploy.plan(f.bundle,f.root,c),/Firmware differs/);
  f=fixture();assert.throws(()=>deploy.plan(f.bundle,f.root,Object.assign({},c,{uid:5})),/target accounts/);
  f=fixture();mkdir(path.join(f.root,'proc/999998'));fs.symlinkSync('/usr/bin/carplay',path.join(f.root,'proc/999998/exe'));
  put(path.join(f.root,'proc/999998/status'),'Uid:\t1001\t1001\nGid:\t1001\t1001\n');
  put(path.join(f.root,'proc/999998/environ'),'LD_PRELOAD=/stock.so\0');
  assert.throws(()=>deploy.plan(f.bundle,f.root,c),/preload differs/);
  f=fixture();put(path.join(f.bundle,'decoder.conf'),'different');assert.throws(()=>deploy.plan(f.bundle,f.root,c),/Artifact differs/);
  f=fixture();put(path.join(f.root,'usr/lib/systemd/system/cluster-render.service'),'shared');assert.throws(()=>deploy.plan(f.bundle,f.root,c),/Conflicting/);
  // A directory symlink may not redirect installed units outside the target root.
  f=fixture();const system=path.join(f.root,'etc/systemd/system');erase(system);
  fs.symlinkSync(path.join(scratch,'outside'),system);assert.throws(()=>deploy.plan(f.bundle,f.root,c),/Unsafe parent/);
  f=fixture();deploy.install(f.bundle,f.root,c);
  put(path.join(f.root,'etc/systemd/system/carplay-research-control.service'),'admin edit');
  assert.throws(()=>deploy.remove(f.root),/modified/);assert(fs.existsSync(path.join(f.root,deploy.ROOT)));
  f=fixture();deploy.install(f.bundle,f.root,c);
  put(path.join(f.root,deploy.ROOT,'control-state.json'),JSON.stringify({enabled:true}));
  assert.throws(()=>deploy.remove(f.root),/Disable/);
  f=fixture();deploy.install(f.bundle,f.root,c);
  put(path.join(f.root,'proc/999999/cmdline'),'/usr/bin/carplay');
  put(path.join(f.root,'proc/999999/maps'),deploy.ROOT+'/libcarplay-research.so');
  assert.throws(()=>deploy.remove(f.root),/still running/);
  // Failure publishing a unit leaves a disabled, removable installation receipt.
  f=fixture();const open=fs.openSync;
  fs.openSync=function(file,flags,mode){if(file===path.join(f.root,'etc/systemd/system/carplay-research-control.service')&&flags==='wx')throw Error('simulated disk failure');return open.apply(fs,arguments);};
  try{assert.throws(()=>deploy.install(f.bundle,f.root,c),/Disabled installation retained/);}finally{fs.openSync=open;}
  assert(deploy.remove(f.root).removed);
  console.log('Offline install/remove: disabled default, firmware/artifact refusal, conflicts, symlinks, active process and partial-install recovery passed');
}finally{erase(scratch);}
