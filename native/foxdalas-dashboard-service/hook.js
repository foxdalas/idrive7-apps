'use strict';
// Store is the sole owner of units/drop-ins. This hook configures a version's
// private runtime; it never restarts CarPlay, changes firmware or arms a ticket.
var fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
var target=require('./target'),runtime=require('./runtime');
function hash(b){return crypto.createHash('sha256').update(b).digest('hex');}
function read(p){var st=fs.lstatSync(p);if(!st.isFile()||st.nlink!==1)throw Error('Expected regular file: '+p);return fs.readFileSync(p);}
function json(p){return JSON.parse(read(p).toString('utf8'));}
function write(p,b,mode){fs.writeFileSync(p,b,{flag:'wx',mode:mode||420});}
function verify(dir,m,reference){
  if(m.format!==1||m.built!==true||m.presentation!=='renderer'||!m.artifacts)throw Error('A built renderer bundle is required');
  if(hash(read(reference))!==m.referenceSha256)throw Error('Unsupported CarPlay firmware; nothing enabled');
  Object.keys(m.artifacts).forEach(function(n){
    if(!/^(?:control\/)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(n)||hash(read(path.join(dir,n)))!==m.artifacts[n])throw Error('Artifact differs: '+n);
  });
  ['libcarplay-research.so','waze-on-cluster','activation.wocplan','activation.json','control/daemon.js'].forEach(function(n){if(!m.artifacts[n])throw Error('Missing native artifact '+n);});
}
function activate(dir,prefix){
  prefix=prefix||'/';dir=fs.realpathSync(dir);
  var template=path.join(dir,'template'),root=path.join(dir,'runtime'),m=json(path.join(template,'manifest.json'));
  verify(template,m,path.join(prefix,'/usr/bin/carplay'));
  if(fs.existsSync(root)) {
    var installed=json(path.join(root,'manifest.json'));
    verify(root,installed,path.join(prefix,'/usr/bin/carplay'));
    if(installed.templateSha256!==hash(read(path.join(template,'manifest.json'))))throw Error('Runtime differs; native upgrade needs maintenance');
    return {status:'Dashboard service already configured',reboot:'Start Dashboard services at the next head-unit restart'};
  }
  ['waze-on-cluster.service','waze-on-cluster.socket','cluster-demo.service'].forEach(function(n){
    ['/etc/systemd/system','/run/systemd/system','/usr/lib/systemd/system','/lib/systemd/system'].forEach(function(d){
      try{fs.lstatSync(path.join(prefix,d,n));throw Error('Conflicting native component: '+n);}catch(e){if(e.code!=='ENOENT')throw e;}
    });
  });
  if(fs.existsSync(path.join(prefix,'/var/opt/carplay-research')))throw Error('Standalone Dashboard installation needs migration first');
  var c=target.target(prefix),stage=fs.mkdtempSync(path.join(dir,'.runtime-'));
  try {
    fs.mkdirSync(path.join(stage,'control'));
    Object.keys(m.artifacts).forEach(function(n){write(path.join(stage,n),read(path.join(template,n)),n==='waze-on-cluster'?493:420);});
    var env=runtime.environment(root,c.stockPreload,true);
    fs.writeFileSync(path.join(stage,'activation.env'),env);
    m.root=root;m.stockPreload=c.stockPreload;m.environmentSha256=hash(env);m.artifacts['activation.env']=hash(env);
    m.templateSha256=hash(read(path.join(template,'manifest.json')));
    write(path.join(stage,'manifest.json'),JSON.stringify(m,null,2)+'\n');
    write(path.join(stage,'control.json'),JSON.stringify({version:1,uid:c.uid,gid:c.gid,uiGid:c.uiGid})+'\n',384);
    write(path.join(stage,'control-state.json'),JSON.stringify({version:1,enabled:false,failures:0,preparedBoot:null,attempt:null,reason:'installed disabled'})+'\n',384);
    fs.chmodSync(stage,493);fs.renameSync(stage,root);
  }catch(e){e.message+='; native service was not enabled';throw e;}
  return {status:'Dashboard service installed disabled',reboot:'Start Dashboard services at the next head-unit restart'};
}
function deactivate(dir,prefix,stop){
  prefix=prefix||'/';
  stop=stop||function(unit){
    var r=cp.spawnSync('systemctl',['stop',unit],{encoding:'utf8',timeout:20000});
    if(r.error||r.status!==0)throw Error('Cannot stop Dashboard service: '+unit);
  };
  var root=path.join(fs.realpathSync(dir),'runtime');
  if(!fs.existsSync(root))return {status:'No configured runtime'};
  var state=json(path.join(root,'control-state.json'));
  if(state.enabled!==false)throw Error('Disable Dashboard patch and restart the head unit before removal');
  var proc=path.join(prefix,'/proc');
  function mapped(){
    fs.readdirSync(proc).filter(function(p){return /^\d+$/.test(p)&&Number(p)!==process.pid;}).forEach(function(p){
      try {
        if(fs.readFileSync(path.join(proc,p,'maps'),'utf8').indexOf(root+'/')>=0)
          throw Error('Dashboard code still mapped; disable patch and restart head unit before removal');
      }catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e;}
    });
  }
  // The decoder executable is mapped while it runs, so check the loader first.
  fs.readdirSync(proc).filter(function(p){return /^\d+$/.test(p);}).forEach(function(p){
    try{if(fs.readFileSync(path.join(proc,p,'maps'),'utf8').indexOf(root+'/libcarplay-research.so')>=0)
      throw Error('Dashboard loader still mapped; disable patch and restart head unit before removal');
    }catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e;}
  });
  ['carplay-research-control.service','carplay-research-video.service','carplay-research-prepare.service'].forEach(function(unit){
    stop(unit);
  });
  mapped();
  return {reboot:'Remove Dashboard service dependencies at the next head-unit restart'};
}
if(require.main===module){try{
  if(process.platform!=='linux'||process.getuid()!==0)throw Error('Store hook requires Linux root');
  var dir=fs.realpathSync(__dirname);
  if(dir.indexOf(target.BASE)!==0||!/^\d+\.\d+\.\d+$/.test(dir.slice(target.BASE.length)))throw Error('Unexpected Store installation path');
  if(!['activate','deactivate'].includes(process.argv[2]))throw Error('Expected activate or deactivate');
  console.log(JSON.stringify(process.argv[2]==='activate'?activate(dir):deactivate(dir)));
}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={activate:activate,deactivate:deactivate,verify:verify};
