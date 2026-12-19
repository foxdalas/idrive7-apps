'use strict';
const assert=require('assert'),observe=require('../patch/control/video').observe;
const executable='/var/opt/carplay-research/waze-on-cluster';
let pidStart='900',mtime=1000,uid=5000,exe=executable;
let v={version:1,pid:42,startTicks:'900',frameId:'18446744073709551615',frameAgeMs:100,
  feed:{state:'shown',target:'map',bmw_route:1,reason:'the stock map holds the slot',page:'decoder ready'}};
const io={lstatSync:()=>({isFile:()=>true,nlink:1,size:300,mode:420,uid,mtime:new Date(mtime)}),
  readlinkSync:()=>exe,readFileSync:file=>file.endsWith('dashboard.json')?JSON.stringify(v):
    file.endsWith('/status')?'Uid:\t5000\t5000\t5000\t5000\n':'42 (decoder with spaces) '+Array(19).fill('0').join(' ')+' '+pidStart+' 0'};
let r=observe(executable,1200,io);assert(r.available);assert.strictEqual(r.frameAgeMs,300);assert(r.bmwRoute);
assert.strictEqual(r.frameId,'18446744073709551615');
assert.strictEqual(r.reason,'the stock map holds the slot');
assert.strictEqual(r.page,'decoder ready');
v.feed.reason='bad\nreason';v.feed.page='x'.repeat(161);
r=observe(executable,1200,io);assert(r.available);assert.strictEqual(r.reason,'');assert.strictEqual(r.page,'');
delete v.feed.reason;delete v.feed.page;
r=observe(executable,1200,io);assert(r.available);assert.strictEqual(r.reason,'');
pidStart='901';assert(!observe(executable,1200,io).available);pidStart='900';
mtime=0;assert(!observe(executable,4000,io).available);mtime=1000;
assert(!observe(executable,999,io).available);
uid=1;assert(!observe(executable,1200,io).available);uid=5000;
exe='/other';assert(!observe(executable,1200,io).available);exe=executable;
v.frameId=42;assert(!observe(executable,1200,io).available);
console.log('Native video status: stale/malformed data, owner mismatch and PID reuse refused');
