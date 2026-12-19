// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Run only after target builds. Records exact artifacts without executing them.
var fs=require('fs'),path=require('path'),crypto=require('crypto');
var root=__dirname, file=path.join(root,'manifest.json'), m=JSON.parse(fs.readFileSync(file,'utf8'));
function hash(b) {return crypto.createHash('sha256').update(b).digest('hex');}
m.artifacts={};
['libcarplay-research.so','waze-on-cluster'].concat(m.presentation==='renderer'?['cluster-render','cluster-render-idrive7']:[]).forEach(function(name){
  var b=fs.readFileSync(path.join(root,name));
  if(b.length<64 || b.toString('hex',0,7)!=='7f454c46020101' || b.readUInt16LE(18)!==62) throw new Error(name+': not x86-64 ELF');
  if(name==='libcarplay-research.so' && b.readUInt16LE(16)!==3) throw new Error('preload must be ET_DYN');
  m.artifacts[name]=hash(b);
});
['activation.wocplan','activation.env','activation.json','ready.js','arm.js','elf.js','deploy.js','LICENSE','carplay.service.conf',
  'control/state.js','control/observe.js','control/daemon.js','control/video.js','carplay-research-control.service','carplay-research-prepare.service'].concat(m.presentation==='renderer'?['decoder.conf','carplay-research-video.service','cluster-render.conf','cluster-render.service','cluster-render.socket']:[]).forEach(function(name){m.artifacts[name]=hash(fs.readFileSync(path.join(root,name)));});
m.built=true;
fs.writeFileSync(file+'.new',JSON.stringify(m,null,2)+'\n',{flag:'wx'});
fs.renameSync(file+'.new',file);
console.log('Target artifacts sealed; not installed or executed');
