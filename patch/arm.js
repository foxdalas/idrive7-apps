// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
var fs=require('fs'),path=require('path'),crypto=require('crypto');
function hash(b){return crypto.createHash('sha256').update(b).digest('hex');}
function verify(root,reference,uid,gid) {
  if(!Number.isInteger(uid) || uid<=0 || !Number.isInteger(gid) || gid<0) throw new Error('supply actual non-root CarPlay uid and gid');
  var m=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
  if(path.resolve(root)!==m.root) throw new Error('arm only from the reviewed installation root');
  if(!m.built || !m.artifacts || !m.artifacts['libcarplay-research.so']) throw new Error('build and seal target artifacts first');
  if(hash(fs.readFileSync(reference))!==m.referenceSha256) throw new Error('firmware differs from reviewed reference');
  Object.keys(m.artifacts).forEach(function(name){
    if(!/^(?:control\/)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name) || hash(fs.readFileSync(path.join(root,name)))!==m.artifacts[name]) throw new Error('artifact differs: '+name);
  });
  if(hash(fs.readFileSync(path.join(root,'activation.wocplan')))!==m.planSha256 || hash(fs.readFileSync(path.join(root,'activation.env')))!==m.environmentSha256)
    throw new Error('plan/environment differs from reviewed bundle');
  return m;
}
function arm(root,reference,uid,gid) {
  verify(root,reference,uid,gid);
  var ticket=path.join(root,'trial.ticket');
  // Never overwrite/rearm silently, including an already-spent ticket.
  var fd=fs.openSync(ticket,'wx',384);
  try {fs.writeSync(fd,'armed\n');fs.fchmodSync(fd,384);fs.fchownSync(fd,uid,gid);fs.fsyncSync(fd);} finally {fs.closeSync(fd);}
  var directory=fs.openSync(root,'r');try{fs.fsyncSync(directory);}finally{fs.closeSync(directory);}
}
if(require.main===module) {
  try {
    if(process.platform!=='linux') throw new Error('arming is a Linux bench operation; nothing was armed');
    if(process.argv.length!==5) throw new Error('usage: arm.js stock-carplay uid gid');
    arm(__dirname,process.argv[2],Number(process.argv[3]),Number(process.argv[4]));
    console.log('One trial armed; no process started or restarted');
  } catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={arm:arm,verify:verify};
