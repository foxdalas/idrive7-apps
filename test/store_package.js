'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const repo=require('../mgu-repo.json');
const app=require('../apps/foxdalas_dashboard/mgu-app.json');
const root=path.join(__dirname,'../native/foxdalas-dashboard-service');
const c=require(root+'/component.json'),m=require(root+'/template/manifest.json');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
assert.strictEqual(repo.components.find(v=>v.id===app.id).requires[c.id],c.version);
assert.strictEqual(c.version,app.version);assert.strictEqual(c.requires['cluster-render'],'0.9.2');
assert.deepStrictEqual(c.restart,[]);assert.strictEqual(c.keepRunning,true);
assert(!c.units.some(u=>u.name.startsWith('cluster-render')));
assert.deepStrictEqual(c.dropins.map(d=>d.unit),['carplay.service']);
assert(c.files.some(f=>f.path==='native-sources.tar.gz'));
for(const name of ['server.js','share.js','firewall.js','cleanup.js'])assert.strictEqual(fs.readFileSync(root+'/logs/'+name,'utf8'),fs.readFileSync(path.join(__dirname,'../patch/logs',name),'utf8'));
assert(c.enable.some(e=>e.unit==='foxdalas-dashboard-logs.socket'));
assert(fs.readFileSync(root+'/systemd/foxdalas-dashboard-logs.service','utf8').includes('ExecStopPost='));
for(const f of c.files)assert(fs.statSync(path.join(root,f.from)).isFile(),f.from);
for(const name of Object.keys(m.artifacts))assert.strictEqual(hash(fs.readFileSync(path.join(root,'template',name))),m.artifacts[name],name);
for(const name of ['hook.js','target.js','prepare.js'])assert.strictEqual(fs.readFileSync(path.join(root,name),'utf8'),fs.readFileSync(path.join(__dirname,'../patch/store',name),'utf8'));
assert.strictEqual(fs.readFileSync(root+'/runtime.js','utf8'),fs.readFileSync(path.join(__dirname,'../patch/runtime.js'),'utf8'));
assert.strictEqual(fs.readFileSync(root+'/template/control/daemon.js','utf8'),fs.readFileSync(path.join(__dirname,'../patch/control/daemon.js'),'utf8'));
for(const name of ['libcarplay-research.so','waze-on-cluster']){
 const b=fs.readFileSync(path.join(root,'template',name));assert.strictEqual(b.toString('hex',0,7),'7f454c46020101');assert.strictEqual(b.readUInt16LE(18),62);
}
const dropin=fs.readFileSync(root+'/systemd/90-dashboard-research.conf','utf8');
assert(dropin.includes('EnvironmentFile=-/run/foxdalas-dashboard-service/activation.env'));
assert(!dropin.includes('ExecStart'));
console.log('Store dependency, packaged sources, exact native hashes, x86-64 artifacts and stock service preservation passed');
