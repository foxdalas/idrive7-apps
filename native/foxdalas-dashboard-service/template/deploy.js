'use strict';
// Explicit target installation; importing this file performs no operations.
// No service starts, stops, enablement, daemon-reload, reboot or arming here.
var fs=require('fs'),path=require('path'),crypto=require('crypto');
var ROOT='/var/opt/carplay-research';
var UNITS='/etc/systemd/system/';
var names=['carplay-research-prepare.service','carplay-research-control.service'];
function hash(b){return crypto.createHash('sha256').update(b).digest('hex');}
function fail(message){throw Error(message);}
function disk(prefix,p){return path.join(prefix,p);}
function regular(file){var st=fs.lstatSync(file);if(!st.isFile()||st.nlink!==1)fail('Expected regular single-link file: '+file);return st;}
function read(file){regular(file);return fs.readFileSync(file);}
function json(file){var b=read(file);if(b.length>1024*1024)fail('Oversized metadata');return JSON.parse(b.toString('utf8'));}
function exists(file){try{fs.lstatSync(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
function parents(file){
  var current=path.parse(file).root;
  path.resolve(path.dirname(file)).slice(current.length).split(path.sep).filter(Boolean).forEach(function(part){
    current=path.join(current,part);
    if(exists(current)&&!fs.lstatSync(current).isDirectory())fail('Unsafe parent: '+current);
  });
}
function protectedParents(prefix,file){
  parents(file);
  if(path.resolve(prefix)!=='/')return; // temporary-root tests do not require root ownership
  var current=path.dirname(file);
  for(;;){
    if(exists(current)){var st=fs.lstatSync(current);if(st.uid!==0||(st.mode&18))fail('Writable/non-root installation parent: '+current);}
    if(current===path.dirname(current))break;
    current=path.dirname(current);
  }
}
function mkdir(dir){
  if(exists(dir)){if(!fs.lstatSync(dir).isDirectory())fail('Unsafe directory');return;}
  mkdir(path.dirname(dir));fs.mkdirSync(dir,493);
}
function syncdir(dir){var fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
function write(file,b,mode){
  parents(file);mkdir(path.dirname(file));var fd=fs.openSync(file,'wx',mode);
  try{fs.writeFileSync(fd,b);fs.fchmodSync(fd,mode);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  syncdir(path.dirname(file));
}
function config(c){
  if(!c||!Number.isInteger(c.uid)||c.uid<=0||!Number.isInteger(c.gid)||c.gid<0||
    !Number.isInteger(c.uiGid)||c.uiGid<=0)fail('Actual CarPlay uid/gid and UI group are required');
  return {version:1,uid:c.uid,gid:c.gid,uiGid:c.uiGid};
}
function accounts(prefix,c,m){
  var passwd=read(disk(prefix,'/etc/passwd')).toString('utf8').split('\n').map(function(line){return line.split(':');});
  if(!passwd.some(function(p){return p.length>=7&&Number(p[2])===c.uid&&Number(p[3])===c.gid;}))fail('CarPlay uid/gid not found in target accounts');
  var groups=read(disk(prefix,'/etc/group')).toString('utf8').split('\n').map(function(line){return line.split(':');});
  if(!groups.some(function(g){return g.length>=4&&Number(g[2])===c.uiGid;}))fail('UI group not found on target');
  if(typeof m.stockPreload!=='string')fail('Re-export bundle with explicit stock preload metadata');
  var proc=disk(prefix,'/proc'),found=[];
  fs.readdirSync(proc).filter(function(n){return /^[1-9][0-9]*$/.test(n);}).forEach(function(pid){
    try{if(fs.readlinkSync(path.join(proc,pid,'exe'))==='/usr/bin/carplay')found.push(pid);}
    catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e;}
  });
  if(found.length>1)fail('Ambiguous CarPlay process');
  if(found.length) {
    var p=path.join(proc,found[0]),status=fs.readFileSync(path.join(p,'status'),'utf8');
    var uid=/^Uid:\s+\d+\s+(\d+)/m.exec(status),gid=/^Gid:\s+\d+\s+(\d+)/m.exec(status);
    if(!uid||!gid||Number(uid[1])!==c.uid||Number(gid[1])!==c.gid)fail('Running CarPlay uid/gid differs');
    var env=fs.readFileSync(path.join(p,'environ'),'utf8').split('\0').filter(function(s){return s.indexOf('LD_PRELOAD=')===0;});
    if(env.length>1||(env[0]||'LD_PRELOAD=').slice(11).split(/[ :]+/).filter(Boolean).join(':')!==m.stockPreload)
      fail('Running CarPlay preload differs from exported stock preload');
    if(fs.readlinkSync(path.join(p,'exe'))!=='/usr/bin/carplay')fail('CarPlay changed during preflight');
  }
}
function units(m){
  var result=names.slice();
  if(m.presentation==='renderer')result=result.concat(['carplay-research-video.service','cluster-render.service','cluster-render.socket']);
  return result.map(function(n){return {source:n,target:UNITS+n};}).concat([
    {source:'carplay.service.conf',target:UNITS+'carplay.service.d/90-dashboard-research.conf'}]);
}
function checkBundle(bundle,prefix,c){
  config(c);
  var m=json(path.join(bundle,'manifest.json'));
  if(exists(path.join(bundle,'INCOMPLETE'))||m.format!==1||m.root!==ROOT||m.built!==true||
    !['stock','renderer'].includes(m.presentation)||!m.artifacts)fail('Build and seal a complete reviewed bundle first');
  var required=['libcarplay-research.so','activation.wocplan','activation.env','activation.json',
    'control/state.js','control/observe.js','control/daemon.js','control/video.js','arm.js','elf.js','deploy.js','carplay.service.conf'].concat(names);
  if(m.presentation==='renderer')required=required.concat(['waze-on-cluster','ready.js','decoder.conf',
    'carplay-research-video.service','cluster-render','cluster-render-idrive7','cluster-render.conf',
    'cluster-render.service','cluster-render.socket']);
  required.forEach(function(n){if(!m.artifacts[n])fail('Missing sealed artifact: '+n);});
  Object.keys(m.artifacts).forEach(function(n){
    if(!/^(?:control\/)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(n)||
      !/^[a-f0-9]{64}$/.test(m.artifacts[n])||hash(read(path.join(bundle,n)))!==m.artifacts[n])fail('Artifact differs: '+n);
  });
  if(hash(read(disk(prefix,'/usr/bin/carplay')))!==m.referenceSha256)fail('Firmware differs from reviewed reference');
  [['activation.wocplan','planSha256'],['activation.env','environmentSha256'],['activation.json','activationJsonSha256']].forEach(function(pair){
    if(m.artifacts[pair[0]]!==m[pair[1]])fail('Inconsistent bundle '+pair[0]);
  });
  if(typeof m.stockPreload!=='string'||(m.stockPreload&&!/^(?:\/[a-zA-Z0-9_./-]+)(?::\/[a-zA-Z0-9_./-]+)*$/.test(m.stockPreload)))fail('Invalid original preload metadata');
  var ld=read(path.join(bundle,'activation.env')).toString('utf8').split('\n').filter(function(s){return s.indexOf('LD_PRELOAD=')===0;});
  if(ld.length!==1||ld[0]!=='LD_PRELOAD='+(m.stockPreload?m.stockPreload+':':'')+ROOT+'/libcarplay-research.so')fail('Environment does not preserve declared stock preload');
  return m;
}
function plan(bundle,prefix,c){
  prefix=path.resolve(prefix);bundle=path.resolve(bundle);
  var m=checkBundle(bundle,prefix,c),root=disk(prefix,ROOT),files=units(m);
  accounts(prefix,c,m);
  noRunning(prefix,m.presentation==='renderer');
  protectedParents(prefix,root);
  if(exists(root))fail('Existing research installation: remove it in maintenance before installing a replacement');
  files.forEach(function(f){protectedParents(prefix,disk(prefix,f.target));if(exists(disk(prefix,f.target)))fail('Existing unit/drop-in: '+f.target);});
  // Never introduce a second RAMSES participant or replace another tool's units.
  if(m.presentation==='renderer') {
    ['waze-on-cluster.service','waze-on-cluster.socket','cluster-demo.service',
      'cluster-render.service','cluster-render.socket'].forEach(function(n){
      ['/etc/systemd/system/','/run/systemd/system/','/usr/lib/systemd/system/','/lib/systemd/system/'].forEach(function(dir){
        if(exists(disk(prefix,dir+n)))fail('Conflicting/shared renderer installation: '+dir+n);
      });
    });
  }
  return {version:1,root:ROOT,enabled:false,restartRequired:true,manifest:m,files:files,config:config(c)};
}
function receiptFiles(p){return p.files.map(function(f){return {path:f.target,sha256:p.manifest.artifacts[f.source]};});}
function install(bundle,prefix,c){
  var p=plan(bundle,prefix,c),root=disk(prefix,ROOT);
  mkdir(path.dirname(root));var stage=fs.mkdtempSync(path.join(path.dirname(root),'.dashboard-install-'));
  var activated=false;
  try {
    Object.keys(p.manifest.artifacts).forEach(function(n){
      var b=read(path.join(bundle,n));if(hash(b)!==p.manifest.artifacts[n])fail('Bundle changed while copying');
      var executable=['waze-on-cluster','cluster-render','cluster-render-idrive7'].includes(n);
      write(path.join(stage,n),b,executable?493:420);
    });
    write(path.join(stage,'manifest.json'),JSON.stringify(p.manifest,null,2)+'\n',420);
    write(path.join(stage,'control.json'),JSON.stringify(p.config)+'\n',384);
    write(path.join(stage,'control-state.json'),JSON.stringify({version:1,enabled:false,failures:0,
      preparedBoot:null,attempt:null,reason:'installed disabled'})+'\n',384);
    write(path.join(stage,'installation.json'),JSON.stringify({version:1,files:receiptFiles(p)})+'\n',384);
    // Installation is published disabled; even interrupted unit installation cannot arm it.
    fs.chmodSync(stage,493);fs.renameSync(stage,root);activated=true;syncdir(path.dirname(root));
    p.files.forEach(function(f){
      var target=disk(prefix,f.target),b=read(path.join(root,f.source));
      write(target,b,420);
    });
    return {installed:true,enabled:false,restartRequired:true,root:ROOT};
  }catch(e){
    // Keep an activated root/receipt for explicit recovery. Never erase files
    // that may have been changed by an administrator or concurrent installer.
    if(!activated)removeTree(stage);
    e.message+='; no service was started. '+(activated?'Disabled installation retained; use remove after inspection.':'Staging removed.');
    throw e;
  }
}
function removeTree(dir){
  fs.readdirSync(dir).forEach(function(n){var f=path.join(dir,n),st=fs.lstatSync(f);
    if(st.isDirectory())removeTree(f);else fs.unlinkSync(f);});fs.rmdirSync(dir);
}
function noRunning(prefix,competitors){
  var proc=disk(prefix,'/proc');
  fs.readdirSync(proc).filter(function(n){return /^[1-9][0-9]*$/.test(n);}).forEach(function(pid){
    if(Number(pid)===process.pid)return;
    try{
      if(competitors) {
        var executable=path.basename(fs.readlinkSync(path.join(proc,pid,'exe')));
        if(['cluster-render','cluster-render-idrive7','cluster-render-idrive8','cluster-demo','waze-on-cluster'].includes(executable))fail('Renderer/decoder already running in PID '+pid);
      }
      var cmd=fs.readFileSync(path.join(proc,pid,'cmdline'),'utf8');
      var maps=fs.readFileSync(path.join(proc,pid,'maps'),'utf8');
      if(cmd.indexOf(ROOT+'/')>=0||maps.indexOf(ROOT+'/')>=0)fail('Managed code still running in PID '+pid+'; maintenance stop required');
    }catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e;}
  });
}
function remove(prefix){
  var root=disk(prefix,ROOT);protectedParents(prefix,root);
  if(!fs.lstatSync(root).isDirectory())fail('Unsafe installation root');
  var m=json(path.join(root,'manifest.json')),receipt=json(path.join(root,'installation.json'));
  if(m.root!==ROOT||!['stock','renderer'].includes(m.presentation))fail('Invalid installed manifest');
  var expected=units(m).map(function(f){return {path:f.target,sha256:m.artifacts[f.source]};});
  if(receipt.version!==1||JSON.stringify(receipt.files)!==JSON.stringify(expected))fail('Invalid installation receipt');
  Object.keys(m.artifacts).forEach(function(n){
    if(!/^(?:control\/)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(n))fail('Invalid installed artifact name');
    var file=path.join(root,n);
    if(exists(file)&&hash(read(file))!==m.artifacts[n])fail('Installed artifact modified; not removing '+n);
  });
  var owned=Object.keys(m.artifacts).concat(['manifest.json','control.json','control-state.json','installation.json','trial.ticket']);
  function inventory(dir,relative){fs.readdirSync(dir).forEach(function(n){
    var name=relative+n,file=path.join(dir,n),st=fs.lstatSync(file);
    if(st.isDirectory()&&name==='control')inventory(file,'control/');
    else if(!st.isFile()||!owned.includes(name))fail('Unmanaged installation content; not removing '+name);
  });}
  inventory(root,'');
  var stateFile=path.join(root,'control-state.json');
  if(exists(stateFile)&&json(stateFile).enabled!==false)fail('Disable the patch before removal');
  if(exists(path.join(root,'trial.ticket'))) {
    if(read(path.join(root,'trial.ticket')).toString()!=='spent\n')fail('Armed ticket: disable before removal');
  }
  noRunning(prefix);
  expected.forEach(function(f){var target=disk(prefix,f.path);protectedParents(prefix,target);
    if(exists(target)&&hash(read(target))!==f.sha256)fail('Installed file modified; not removing '+f.path);});
  // Only owned unit files are removed. Original CarPlay units and other drop-ins remain.
  expected.forEach(function(f){var target=disk(prefix,f.path);if(exists(target)){fs.unlinkSync(target);syncdir(path.dirname(target));}});
  removeTree(root);syncdir(path.dirname(root));
  return {removed:true,restartRequired:true};
}
if(require.main===module){
  try{
    var mode=process.argv[2];
    if(!['plan','install','remove'].includes(mode))fail('Usage: deploy.js plan|install BUNDLE UID GID UI_GID | remove');
    if(mode!=='plan'&&(process.platform!=='linux'||process.getuid()!==0))fail('Install/remove requires Linux root; nothing changed');
    var result;
    if(mode==='remove'){if(process.argv.length!==3)fail('remove takes no arguments');result=remove('/');}
    else {
      if(process.argv.length!==7)fail('Supply bundle and actual UID GID UI_GID');
      var c={uid:Number(process.argv[4]),gid:Number(process.argv[5]),uiGid:Number(process.argv[6])};
      result=(mode==='plan'?plan:install)(process.argv[3],'/',c);
    }
    console.log(JSON.stringify(result,null,2));
    console.log('No services restarted or patch armed. Installed state is disabled. Apply systemd changes during maintenance.');
  }catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={plan:plan,install:install,remove:remove,ROOT:ROOT};
