'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path'),os=require('os');
const target=require('../patch/store/target').target;
const root=fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-store-target-'));
function put(name,value){fs.writeFileSync(path.join(root,name),value);}
fs.mkdirSync(path.join(root,'etc'));fs.mkdirSync(path.join(root,'proc'));fs.mkdirSync(path.join(root,'proc/123'));
put('etc/group','tm_oap_app:x:1002:\nhmi_5000:x:5000:\nmgu_ufipc:x:400:\nvideo:x:44:\n');
fs.symlinkSync('/usr/bin/carplay',path.join(root,'proc/123/exe'));
put('proc/123/stat','123 (carplay name) S '+Array(18).fill('0').join(' ')+' 12345\n');
put('proc/123/status','Uid:\t1001\t1001\t1001\t1001\nGid:\t1001\t1001\t1001\t1001\n');
put('proc/123/environ','A=B\0LD_PRELOAD=/stock/one.so /stock/two.so\0');
assert.deepStrictEqual(target(root),{uid:1001,gid:1001,uiGid:1002,stockPreload:'/stock/one.so:/stock/two.so'});
put('proc/123/environ','LD_PRELOAD=/var/opt/foxdalas-dashboard-service/versions/0.1.15/runtime/libcarplay-research.so\0');
assert.throws(()=>target(root),/still mapped/);
put('proc/123/environ','LD_PRELOAD=/one.so\0LD_PRELOAD=/two.so\0');assert.throws(()=>target(root),/Ambiguous/);
put('proc/123/environ','');assert.strictEqual(target(root).stockPreload,'');
put('etc/group','tm_oap_app:x:0:\n');assert.throws(()=>target(root),/group/);
console.log('Store discovery: real process credentials, supplementary app group, stock preload and refusal checks passed');
