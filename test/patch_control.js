'use strict';
const assert=require('assert'),EventEmitter=require('events');
const create=require('../apps/foxdalas_dashboard/src/patch_control').create;
let socket,requests=[],renders=0;
const timers=new Map();let seq=0;
const clock={setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);}};
function connect(){socket=new EventEmitter();socket.destroy=()=>{};socket.setTimeout=()=>{};socket.write=text=>requests.push(JSON.parse(text));return socket;}
function response(enabled,actual,video){socket.emit('data',Buffer.from(JSON.stringify({version:1,ok:true,enabled,actual,ready:true,video,
  canEnable:!enabled,canDisable:enabled||actual==='patched',pending:enabled?actual!=='patched':actual==='patched',reason:'test'})+'\n'));}
const c=create(()=>renders++,connect,clock);c.start();socket.emit('connect');assert.strictEqual(requests[0].cmd,'status');
response(false,'stock',{available:true,pid:42,frameId:'99',frameAgeMs:100,state:'shown',target:'map',bmwRoute:false,reason:'the stock map holds the slot',page:'decoder ready'});
assert(c.videoText().includes('Frame 99'));c.pipeline().state='tampered';assert.strictEqual(c.pipeline().state,'shown');
assert(c.videoText().includes('the stock map holds the slot'));
assert.strictEqual(c.pipeline().page,'decoder ready');
assert(c.canEnable());c.enable();socket.emit('connect');assert.strictEqual(requests[1].cmd,'enable');
c.disable();assert.strictEqual(requests.length,2,'busy suppresses duplicate commands');
response(true,'stock');assert(c.text().includes('Restart head unit'));
c.disable();socket.emit('connect');assert.strictEqual(requests[2].cmd,'disable');response(false,'patched');
assert(c.text().includes('Disabled'));assert(c.text().includes('Restart head unit'));
c.stop();const before=renders;socket.emit('data',Buffer.from('{}\n'));assert.strictEqual(renders,before);assert(!c.canEnable());
assert.strictEqual(c.pipeline(),null);
c.start();socket.emit('error',Error('no daemon'));assert(c.text().includes('unavailable'));assert(!c.canEnable());c.stop();
console.log('Dashboard patch controls: status, enable/disable, pending restart, busy, disconnect and late-response cancellation passed');
