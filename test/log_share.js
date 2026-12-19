'use strict';
const assert=require('assert'),zlib=require('zlib');
const sharing=require('../patch/logs/share'),fw=require('../patch/logs/firewall');
async function test(){
 let now=1000;const m=sharing.manager(()=>now),capture=JSON.stringify({version:2,events:[{sample:{text:'Rue été'}}]});
 const a=m.save(capture,{actual:'stock'});assert(/^http:\/\/172\.16\.222\.97:8476\/[a-f0-9]{32}\/$/.test(a.url));
 const base=new (require('url').URL)(a.url).pathname;
 function get(url,extra){let result;const req=Object.assign({url,method:'GET',headers:{host:'172.16.222.97:8476'},socket:{remoteAddress:'172.16.222.100'}},extra);
  m.handler(req,{writeHead(code,headers){result={code,headers};},end(body){result.body=body;}});return result;}
 assert.strictEqual(get(base).code,200);
 const archive=get(base+'dashboard-diagnostics.json.gz');assert.strictEqual(archive.code,200);
 const decoded=JSON.parse(zlib.gunzipSync(archive.body));assert.strictEqual(decoded.navigation.events[0].sample.text,'Rue été');assert.strictEqual(decoded.native.actual,'stock');
 for(const q of [base+'../../etc/passwd','/','/wrong/',base+'?token=x'])assert.strictEqual(get(q).code,404);
 assert.strictEqual(get(base,{headers:{host:'evil.example'}}).code,404);
 assert.strictEqual(get(base,{socket:{remoteAddress:'192.168.1.1'}}).code,404);
 assert.strictEqual(get(base,{method:'POST'}).code,404);
 m.save(capture,{});assert.strictEqual(get(base).code,404);
 now+=sharing.TTL;assert.strictEqual(m.current(),null);assert.strictEqual(get(base).code,404);
 assert.throws(()=>m.save('x'.repeat(sharing.LIMIT+1),{}),/exceeds/);
 assert.throws(()=>m.save('{"version":2}',{}),/Invalid/);
 const calls=[];await fw.open(async args=>{calls.push(args);return '  tcp dport 8476 accept comment "foxdalas-dashboard-logs" # handle 42\n  tcp dport 22 accept comment "other" # handle 43\n';});
 assert(calls.some(a=>a.includes('42')&&a[0]==='delete'));assert(!calls.some(a=>a.includes('43')&&a[0]==='delete'));
 assert(calls.some(a=>a.includes('"wlan_bridge"')&&a.includes('172.16.222.0/24')&&a.includes('8476')));
 const client=require('../apps/foxdalas_dashboard/src/log_share');let callback,clockNow=1000;
 const c=client.create(()=>{},async q=>q.cmd==='save'?{url:a.url,expires:clockNow+600000}:{stopped:true},{now:()=>clockNow,setTimeout:fn=>{callback=fn;},clearTimeout:()=>{}});
 await c.save(capture);assert.strictEqual(c.url(),a.url);callback();assert.strictEqual(c.url(),null);
 await c.save(capture);await c.stop();assert.strictEqual(c.url(),null);
 const bad=client.create(()=>{},async()=>({url:'http://evil/',expires:Date.now()+10000}));await bad.save(capture);assert.strictEqual(bad.url(),null);
 const png=require('../apps/foxdalas_dashboard/src/qr').qrPng(a.url,300);assert.strictEqual(png.png.toString('hex',0,8),'89504e470d0a1a0a');assert(png.width<=300);
 console.log('Diagnostic download: gzip data, token rotation, expiry, method/host/subnet/path restrictions, scoped firewall and client/QR passed');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
