'use strict';
// Offline: generate a Store companion from a sealed target build, never install.
var fs=require('fs'),path=require('path'),crypto=require('crypto');
var runtime=require('../runtime');
var ID='foxdalas-dashboard-service',BASE='/var/opt/'+ID+'/current';
function hash(b){return crypto.createHash('sha256').update(b).digest('hex');}
function packageTool(bundle,out,version,sourceArchive){
  if(!sourceArchive||!fs.statSync(sourceArchive).isFile())throw Error('Corresponding native source archive is required');
  if(!/^\d+\.\d+\.\d+$/.test(version)||fs.existsSync(out))throw Error('Supply semver and a new output directory');
  var m=JSON.parse(fs.readFileSync(path.join(bundle,'manifest.json'),'utf8'));
  if(m.built!==true||m.presentation!=='renderer')throw Error('Build and seal native renderer bundle first');
  Object.keys(m.artifacts||{}).forEach(function(n){
    if(!/^(?:control\/)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(n)||hash(fs.readFileSync(path.join(bundle,n)))!==m.artifacts[n])throw Error('Artifact differs: '+n);
  });
  ['libcarplay-research.so','waze-on-cluster'].forEach(function(n){var b=fs.readFileSync(path.join(bundle,n));
    if(b.length<64||b.toString('hex',0,7)!=='7f454c46020101'||b.readUInt16LE(18)!==62)throw Error('Expected x86-64 native build: '+n);});
  fs.mkdirSync(out);fs.mkdirSync(path.join(out,'template'));fs.mkdirSync(path.join(out,'template/control'));fs.mkdirSync(path.join(out,'systemd'));fs.mkdirSync(path.join(out,'logs'));
  var c={id:ID,kind:'tool',version:version,title:'Dashboard service',
    description:'Installed automatically with Dashboard; disabled until explicitly enabled in the app.',
    requires:{'mgu-deploy':'0.8.35','cluster-render':'0.9.2'},uninstallable:true,mguHmi:['ID7'],
    activate:['node','hook.js','activate'],deactivate:['node','hook.js','deactivate'],
    files:[],units:[],dropins:[],enable:[],restart:[],keepRunning:true};
  function file(name,bytes,mode){fs.writeFileSync(path.join(out,name),bytes,{flag:'wx',mode:mode==='0755'?493:420});c.files.push({path:name,from:name,mode:mode||'0644'});}
  ['server.js','share.js','firewall.js','cleanup.js'].forEach(function(n){file('logs/'+n,fs.readFileSync(path.join(__dirname,'../logs',n)));});
  ['hook.js','target.js','prepare.js'].forEach(function(n){file(n,fs.readFileSync(path.join(__dirname,n)));});
  file('runtime.js',fs.readFileSync(path.join(__dirname,'../runtime.js')));
  file('native-sources.tar.gz',fs.readFileSync(sourceArchive));
  file('BUILDING.md',fs.readFileSync(path.join(__dirname,'BUILDING.md')));
  // Use Store's shared cluster-render, not a second renderer owned by Dashboard.
  ['cluster-render','cluster-render-idrive7','cluster-render.conf','cluster-render.service','cluster-render.socket'].forEach(function(n){delete m.artifacts[n];});
  Object.keys(m.artifacts).forEach(function(n){file('template/'+n,fs.readFileSync(path.join(bundle,n)),n==='waze-on-cluster'?'0755':'0644');});
  file('template/manifest.json',JSON.stringify(m,null,2)+'\n');
  function unit(name,text){fs.writeFileSync(path.join(out,'systemd',name),text);c.units.push({name:name,from:'systemd/'+name});}
  unit('foxdalas-dashboard-logs.socket','[Unit]\nDescription=Dashboard diagnostic sharing socket\n[Socket]\nListenStream=/run/foxdalas-dashboard-logs/control.sock\nSocketMode=0660\nSocketUser=root\nSocketGroup=tm_oap_app\nDirectoryMode=0755\n[Install]\nWantedBy=sockets.target\n');
  unit('foxdalas-dashboard-logs.service','[Unit]\nDescription=Dashboard temporary hotspot diagnostic download\nRequires=foxdalas-dashboard-logs.socket\nAfter=foxdalas-dashboard-logs.socket\n[Service]\nUser=root\nGroup=root\nExecStart=/usr/bin/node '+BASE+'/logs/server.js\nExecStopPost=/usr/bin/node '+BASE+'/logs/cleanup.js\nNoNewPrivileges=yes\nProtectHome=yes\nPrivateTmp=yes\nRestart=on-failure\nRestartSec=3\n');
  c.enable.push({unit:'foxdalas-dashboard-logs.socket',target:'sockets.target'});
  var root=BASE+'/runtime';
  unit('carplay-research-control.service',runtime.controlUnit(root));
  unit('carplay-research-video.service',runtime.decoderUnit(root));
  unit('carplay-research-prepare.service',runtime.prepareUnit(root)
    .replace('ExecStart=/usr/bin/node '+root+'/control/daemon.js prepare',
      'RuntimeDirectory=foxdalas-dashboard-service\nRuntimeDirectoryMode=0755\nExecStart=/usr/bin/node '+BASE+'/prepare.js'));
  var name='90-dashboard-research.conf';
  fs.writeFileSync(path.join(out,'systemd',name),runtime.carplayDropIn(root,true)
    .replace(root+'/activation.env','/run/foxdalas-dashboard-service/activation.env'));
  c.dropins.push({unit:'carplay.service',name:name,from:'systemd/'+name});
  fs.writeFileSync(path.join(out,'component.json'),JSON.stringify(c,null,2)+'\n');
  return c;
}
if(require.main===module){try{
  if(process.argv.length!==6)throw Error('Usage: package.js SEALED_BUNDLE NEW_OUTPUT VERSION SOURCE_ARCHIVE');
  console.log(JSON.stringify(packageTool(path.resolve(process.argv[2]),path.resolve(process.argv[3]),process.argv[4],path.resolve(process.argv[5]))));
}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={packageTool:packageTool};
