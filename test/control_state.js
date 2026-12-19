'use strict';
const assert=require('assert'),model=require('../patch/control/state');
let disk=null,ticket=false,arms=0,good=true;
const io={attempted:()=>true,load:()=>disk&&JSON.parse(JSON.stringify(disk)),save:s=>{disk=JSON.parse(JSON.stringify(s));},
  disarm:()=>{ticket=false;},arm:()=>{assert(!ticket);ticket=true;arms++;},verify:()=>{if(!good)throw Error('wrong firmware');}};
let s=model.create(io);s.prepare('boot1');assert(!ticket);
s.command('enable');assert(!ticket,'enable waits for new head-unit boot');
s.prepare('boot1');assert(!ticket);
s=model.create(io);s.prepare('boot2');assert(ticket);assert.strictEqual(arms,1);
s.prepare('boot2');assert.strictEqual(arms,1,'no repeat arming in same boot');
s.observe({actual:'patched',token:'123:456'},0);
assert(!s.status().pending);s.observe({actual:'patched',token:'123:456'},60000);
assert(disk.attempt.healthy);s.command('disable');assert(!ticket);assert(s.status().pending);
s=model.create(io);s.prepare('boot3');assert(!ticket);assert(!s.status().enabled);
s.command('enable');s=model.create(io);s.prepare('boot4');assert(ticket);
s.observe({actual:'patched',token:'12:1'},0);s.observe({actual:'stock',token:'12:2'},2000);
assert(!s.status().enabled);assert(!ticket);assert(s.status().reason.includes('process ended'));
// Three unconfirmed boots suspend automatic arming, including a daemon that never observed CarPlay.
s.command('enable');
for(let i=5;i<=8;i++){s=model.create(io);s.prepare('boot'+i);}
assert(!ticket);assert(!s.status().enabled);assert.strictEqual(s.status().failures,3);
s.command('enable');assert.strictEqual(s.status().failures,0);
good=false;s=model.create(io);s.prepare('boot9');assert(!ticket);assert(!s.status().enabled);
assert.throws(()=>s.command('enable'),/wrong firmware/);
assert.throws(()=>s.command('reboot'),/Unsupported/);
assert.throws(()=>model.valid({}),/Invalid/);
console.log('Persistent off, boot-only arming, PID reuse, failure suspension, verification refusal and no restart passed');

// A failed persistence operation must not enable an in-memory-only desired state.
let failed=model.create({load:()=>null,save:()=>{throw Error('disk full');},disarm:()=>{},arm:()=>{},verify:()=>{}});
assert.throws(()=>failed.command('enable'),/disk full/);assert(!failed.status().enabled);
// Mixed bytes during startup are tolerated briefly; a stable mixed state suspends.
disk=null;good=true;s=model.create(io);s.command('enable');s.prepare('mixed-boot');
s.observe({actual:'mixed',token:'15:1'},0);assert(s.status().enabled);
s.observe({actual:'mixed',token:'15:1'},2000);assert(!s.status().enabled);assert(!ticket);

// A boot in which the ticket was never consumed is not a failed patched start.
disk=null;io.attempted=()=>false;s=model.create(io);s.command('enable');
for(let i=0;i<5;i++){s=model.create(io);s.prepare('idle-'+i);}
assert(s.status().enabled);assert.strictEqual(s.status().failures,0);

let removed=false;
const enabled=model.initial();enabled.enabled=true;
const broken=model.create({load:()=>enabled,save:()=>{throw Error('disk full');},
  disarm:()=>{},invalidate:()=>{removed=true;},verify:()=>{}});
assert.throws(()=>broken.command('disable'),/disk full/);
assert(removed);assert(!broken.status().ready);assert(broken.status().error);

// rename succeeded, but the following fsync failed: reject and remove enable.
let durable=null,disarmed=false;
const partial=model.create({load:()=>null,save:value=>{durable=value;throw Error('fsync failed');},
  disarm:()=>{disarmed=true;},invalidate:()=>{durable=null;},verify:()=>{}});
assert.throws(()=>partial.command('enable'),/fsync failed/);
assert.strictEqual(durable,null);assert(disarmed);assert(!partial.status().enabled);
assert(!partial.status().ready);
