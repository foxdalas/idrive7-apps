'use strict';
// File-only arming policy tests with synthetic ELF bytes. No program is loaded
// or executed, no real firmware is armed, and no privileged uid is requested.
var assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
var arm=require('../patch/arm').arm;
var dir=fs.mkdtempSync(path.join(os.tmpdir(),'carplay-arm-test-')),user=os.userInfo();
function hash(b){return crypto.createHash('sha256').update(b).digest('hex');}
try {
 var firmware=Buffer.from('synthetic reference, never executable');
 var reference=path.join(dir,'reference');fs.writeFileSync(reference,firmware);
 var files={'libcarplay-research.so':'synthetic artifact, never loaded','activation.wocplan':'test plan','activation.env':'test env'};
 var m={root:dir,built:true,referenceSha256:hash(firmware),artifacts:{},planSha256:hash(files['activation.wocplan']),environmentSha256:hash(files['activation.env'])};
 Object.keys(files).forEach(function(n){fs.writeFileSync(path.join(dir,n),files[n]);m.artifacts[n]=hash(files[n]);});
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(m));
 assert.throws(function(){arm(dir,reference,0,user.gid);},/non-root/);
 fs.appendFileSync(reference,'changed');
 assert.throws(function(){arm(dir,reference,user.uid,user.gid);},/firmware/);fs.writeFileSync(reference,firmware);
 fs.appendFileSync(path.join(dir,'activation.env'),'changed');
 assert.throws(function(){arm(dir,reference,user.uid,user.gid);},/artifact/);fs.writeFileSync(path.join(dir,'activation.env'),files['activation.env']);
 if(user.uid!==0) {
   arm(dir,reference,user.uid,user.gid);
   var ticket=path.join(dir,'trial.ticket');assert.strictEqual(fs.readFileSync(ticket,'utf8'),'armed\n');
   assert.strictEqual(fs.statSync(ticket).mode & 511,384);
   assert.throws(function(){arm(dir,reference,user.uid,user.gid);},/EEXIST/);
   fs.writeFileSync(ticket,'spent\n');assert.throws(function(){arm(dir,reference,user.uid,user.gid);},/EEXIST/);
 }
 console.log('Arming policy: reference/artifact mismatch, explicit uid and refusal to rearm passed (synthetic files only)');
} finally {fs.readdirSync(dir).forEach(function(n){fs.unlinkSync(path.join(dir,n));});fs.rmdirSync(dir);}
