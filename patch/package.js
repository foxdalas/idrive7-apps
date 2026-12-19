// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Offline source/configuration bundle. Never calls systemctl, starts Docker,
// builds a target, connects over SSH, or executes a firmware binary.
var fs=require('fs'),path=require('path'),cp=require('child_process'),crypto=require('crypto');
var activation=require('./activation'),runtime=require('./runtime');
var lock=require('../third_party/idrive-apps/UPSTREAM.json');
function command(bin,args) {
  var r=cp.spawnSync(bin,args,{encoding:'utf8',maxBuffer:1024*1024});
  if(r.error) throw r.error;
  if(r.status!==0) throw new Error(bin+' failed: '+r.stderr);
  return r.stdout.trim();
}
function write(dir,name,text) { fs.writeFileSync(path.join(dir,name),text,{flag:'wx',mode:420}); }
function packageSource(image,options) {
  var opts=options || {}, root='/var/opt/carplay-research';
  if(typeof opts.stockPreload!=='string') throw new Error('supply the stock service LD_PRELOAD explicitly (empty string if none)');
  var plan=activation.create(image,opts), preload=activation.preload(image,plan);
  var env=runtime.environment(root,opts.stockPreload,plan.presentation==='renderer');
  if(!opts.upstream || command('git',['-C',opts.upstream,'rev-parse','HEAD'])!==lock.revision)
    throw new Error('upstream checkout must be pinned at '+lock.revision);
  var out=path.resolve(opts.out || '');
  if(!opts.out || fs.existsSync(out)) throw new Error('output must be a new directory');
  // Validate all bundled vendored files against recorded local/original hashes.
  Object.keys(lock.files).forEach(function(f) {
    var expected=lock.localChanges && lock.localChanges[f] ? lock.localChanges[f].sha256 : lock.files[f];
    var bytes=fs.readFileSync(path.join(__dirname,'../third_party/idrive-apps',f));
    if(crypto.createHash('sha256').update(bytes).digest('hex')!==expected) throw new Error('vendor integrity mismatch '+f);
  });
  fs.mkdirSync(out);
  write(out,'INCOMPLETE','Bundle construction has not completed.\n');
  command('git',['-C',opts.upstream,'archive','--format=tar','--output='+path.join(out,'upstream.tar'),lock.revision,
    'native/cluster-render','native/waze-on-cluster','LICENSE','LICENSES']);
  fs.mkdirSync(path.join(out,'source'));
  command('tar',['-xf',path.join(out,'upstream.tar'),'-C',path.join(out,'source')]);
  var source=path.join(out,'source/native/waze-on-cluster');
  fs.writeFileSync(path.join(source,'preload/wocpatch.c'),fs.readFileSync(path.join(__dirname,'../third_party/idrive-apps/native/waze-on-cluster/preload/wocpatch.c')));
  fs.writeFileSync(path.join(source,'preload/trial.h'),fs.readFileSync(path.join(__dirname,'native/trial.h')));
  var makefile=path.join(source,'Makefile'), makeText=fs.readFileSync(makefile,'utf8');
  var prerequisite='$(T)/libwocpatch.so: preload/wocpatch.c';
  if(makeText.split(prerequisite).length!==2) throw new Error('preload build rule changed');
  fs.writeFileSync(makefile,makeText.replace(prerequisite,prerequisite+' preload/trial.h'));
  var main=path.join(source,'src/main.cpp'), text=fs.readFileSync(main,'utf8');
  fs.writeFileSync(main,require('./decoder_source').transform(text));
  fs.writeFileSync(path.join(source,'src/dashboard_telemetry.h'),fs.readFileSync(path.join(__dirname,'native/dashboard_telemetry.h')));
  // Preserve all upstream defaults except explicit profile choices.
  write(out,'activation.json',JSON.stringify(plan,null,2)+'\n');
  write(out,'activation.wocplan',preload);
  write(out,'activation.env',env);
  write(out,'carplay.service.conf',runtime.carplayDropIn(root,plan.presentation==='renderer'));
  write(out,'ready.js',fs.readFileSync(path.join(__dirname,'ready.js')));
  if(plan.presentation==='renderer') {
    write(out,'decoder.conf',runtime.decoderConfig(plan));
    write(out,'carplay-research-video.service',runtime.decoderUnit(root));
    var renderer=path.join(out,'source/native/cluster-render');
    write(out,'cluster-render.conf',fs.readFileSync(path.join(renderer,'cluster-render.conf'),'utf8')
      .replace('generation = auto','generation = 7').replace('local_conf = /var/opt/cluster-render/cluster-render.local.conf','local_conf ='));
    write(out,'cluster-render.service',fs.readFileSync(path.join(renderer,'systemd/cluster-render.service'),'utf8')
      .replace(/\/var\/opt\/cluster-render\/current/g,root));
    write(out,'cluster-render.socket',fs.readFileSync(path.join(renderer,'systemd/cluster-render.socket')));
  }
  fs.mkdirSync(path.join(out,'control'));
  ['state.js','observe.js','daemon.js','video.js'].forEach(function(name){write(out,'control/'+name,fs.readFileSync(path.join(__dirname,'control',name)));});
  write(out,'elf.js',fs.readFileSync(path.join(__dirname,'elf.js')));
  write(out,'control.json.example',JSON.stringify({version:1,uid:null,gid:null,uiGid:null},null,2)+'\n');
  write(out,'carplay-research-control.service',runtime.controlUnit(root));
  write(out,'carplay-research-prepare.service',runtime.prepareUnit(root));
  write(out,'arm.js',fs.readFileSync(path.join(__dirname,'arm.js')));
  write(out,'deploy.js',fs.readFileSync(path.join(__dirname,'deploy.js')));
  write(out,'LICENSE',fs.readFileSync(path.join(out,'source/LICENSE')));
  write(out,'manifest.json',JSON.stringify({format:1,upstream:lock.revision,referenceSha256:plan.imageSha256,
    stockPreload:opts.stockPreload,
    buildId:plan.buildId,presentation:plan.presentation,backports:plan.backports,root:root,
    activationJsonSha256:crypto.createHash('sha256').update(JSON.stringify(plan,null,2)+'\n').digest('hex'),
    planSha256:crypto.createHash('sha256').update(preload).digest('hex'),
    environmentSha256:crypto.createHash('sha256').update(env).digest('hex'),
    modifications:['one-use persistent preload ticket','decoder PID in readiness report','bounded decoder telemetry'],
    built:false},null,2)+'\n');
  write(out,'build.sh', '#!/bin/sh\nset -eu\ncd "$(dirname "$0")"\n'+
    '# Build only. These upstream targets use Docker; they do not start a car/bench.\n'+
    'make -C source/native/cluster-render target\n'+
    'make -C source/native/waze-on-cluster target\n'+
    'cp source/native/waze-on-cluster/build/target/libwocpatch.so libcarplay-research.so\n'+
    'cp source/native/waze-on-cluster/build/target/waze-on-cluster waze-on-cluster\n'+
    (plan.presentation==='renderer'?'cp source/native/cluster-render/build/target/cluster-render cluster-render\n'+
      'cp source/native/cluster-render/build/target/cluster-render-idrive7 cluster-render-idrive7\n':'')+
    'node seal.js\n');
  write(out,'seal.js',fs.readFileSync(path.join(__dirname,'seal.js')));
  write(out,'README.md',[
    '# CarPlay research bundle','',
    'Optional control service: configure control.json from its example with actual',
    'CarPlay uid/gid and authorized UI gid; keep it root-owned mode 0600.',
    'Install the reviewed control unit separately. Dashboard alone installs no daemon.',
    'Managed mode saves enable/disable and arms at most once per head-unit boot.',
    'It never restarts CarPlay; changes wait for a head-unit restart.',
    '',
    'Selected backports: '+(plan.backports.length?plan.backports.join(', '):'none')+'.',
    'on-ramp-036 changes classification only; no live validation is claimed.',
    'This directory contains a source/configuration bundle, not a tested deployment.',
    'Build with `sh build.sh` on a build host with the required Docker toolchain.',
    'After building: `node deploy.js plan BUNDLE UID GID UI_GID` reviews installation.',
    '`node deploy.js install BUNDLE UID GID UI_GID` installs on Linux as root, disabled.',
    '`node deploy.js remove` removes only owned files after disabling and stopping managed processes.',
    'Neither command starts/stops services, reloads systemd, restarts CarPlay, or arms a ticket.',
    'Apply systemd changes during maintenance; Enable in Dashboard still waits for the next boot.',
    '',
    'The renderer profile includes its matching cluster-render binaries/configuration and socket unit.',
    'Installation refuses an existing/shared renderer or WOC installation rather than replacing it.',
    'Reuse exactly one renderer; do not run a second participant beside another',
    'cluster-render/cluster-demo. Decoder unit conflicts with upstream WOC.',
    '',
    'On the future bench, the bundle root is '+root+'. Keep it root-owned and',
    'not writable by carplay/hmi users. Preserve the stock CarPlay ExecStart and',
    'its original LD_PRELOAD (supplied explicitly when exporting this bundle).',
    'Review carplay.service.conf as a service drop-in; activation.env appends our',
    'library to that original preload. It does not change crash/restart policy.',
    '',
    'After building, arm.js checks the executable SHA-256, sealed artifacts and',
    'plan/environment. It requires the actual CarPlay uid/gid explicitly:',
    '`node arm.js /usr/bin/carplay UID GID` creates one 0600 trial.ticket.',
    'It starts no process. No patch applies without a ticket. The preload consumes',
    'the ticket durably before any write, only in the matching executable. Later',
    'starts run stock without a new ticket. In manual mode a new arm is explicit. Missing AVB readiness',
    'refuses a renderer-profile patch; a PID-checked report prevents reuse after',
    'the receiver exits. No guarantee covers a failure after that readiness check.',
    '',
    'Native BMW guidance remains visible; its route state is observed to yield the map.',
    'Our turn card, guidance hooks, UDP,',
    'HUD and saved upstream user settings are disabled. The reference safe area',
    'is 504x368 at (286,72), not an 8-pixel alignment strip; verify actual crop.',
    'The decoder still uses the upstream transport/render and liveness logic.',
    'No new keyframe recovery command has been implemented.',
    '',
    'Remove/rename trial.ticket to disarm future starts. That does not undo a',
    'running patched process; do not restart CarPlay without bench-specific',
    'procedures. No production boot-loop recovery or permanent arming is claimed.',
    '',
    'source/ contains complete pinned component sources and license notices,',
    'with local modifications recorded in manifest.json. Preserve them',
    'when redistributing built GPL components. BMW firmware is not included.',''
  ].join('\n'));
  fs.unlinkSync(path.join(out,'INCOMPLETE'));
  return out;
}
if(require.main===module) {
  try {
    var args=process.argv.slice(2),file=args.shift(),o={};
    if(!file) throw new Error('usage: package.js carplay --coding 7 --upstream checkout --stock-preload PATHS|- --out new-directory [--geometry file] [--presentation renderer|stock] [--backport on-ramp-036|on-ramp-defaults]');
    while(args.length) {var key=args.shift(),value=args.shift();if(['--coding','--upstream','--stock-preload','--out','--geometry','--presentation','--backport'].indexOf(key)<0 || value===undefined || o[key]!==undefined) throw new Error('invalid/duplicate option '+key);o[key]=value;}
    console.log(packageSource(fs.readFileSync(file),{coding:o['--coding'],upstream:o['--upstream'],out:o['--out'],
      stockPreload:o['--stock-preload']==='-'?'':o['--stock-preload'],
      geometry:o['--geometry']?JSON.parse(fs.readFileSync(o['--geometry'],'utf8')):undefined,presentation:o['--presentation'],backport:o['--backport']}));
  } catch(e) {console.error(e.message);process.exitCode=1;}
}
module.exports={packageSource:packageSource};
