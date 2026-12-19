'use strict';
const assert=require('assert'),EventEmitter=require('events');
const serve=require('../patch/control/daemon').serve;
let accept,commands=[];
const transport={createServer(fn){accept=fn;return {on(){},listen(){}};}};
serve({command(cmd){commands.push(cmd);return {version:1};}},'/not-opened',null,transport);
function request(text){
  const s=new EventEmitter();s.destroy=()=>{s.destroyed=true;s.emit('close');};s.end=data=>{s.response=JSON.parse(data);s.emit('close');};s.setTimeout=()=>{};
  accept(s);s.emit('data',Buffer.from(text));return s;
}
assert(request('{"version":1,"cmd":"status"}\n').response.ok);
assert(request('{"version":1,"cmd":"enable"}\n').response.ok);
assert(request('{"version":1,"cmd":"disable"}\n').response.ok);
for(const cmd of ['reboot','prepare','arm','exec'])assert(!request(JSON.stringify({version:1,cmd})+'\n').response.ok);
assert(!request('{"version":1,"cmd":"enable","path":"/tmp/evil"}\n').response.ok);
assert(request('x'.repeat(257)).destroyed);
assert(!request('bad\n').response.ok);
assert.deepStrictEqual(commands,['status','enable','disable']);
console.log('Control protocol: bounded requests and whitelist; no socket, service or process started');

const runtime=require('../patch/runtime');
const drop=runtime.carplayDropIn('/var/opt/carplay-research',true);
assert(drop.includes('Wants=carplay-research-prepare.service carplay-research-control.service'));
assert(drop.includes('After=carplay-research-prepare.service'));
assert(!drop.includes('After=carplay-research-control.service'));
assert(runtime.prepareUnit('/var/opt/carplay-research').includes('RemainAfterExit=yes'));
assert(runtime.controlUnit('/var/opt/carplay-research').includes('After=carplay.service'));
assert(!runtime.controlUnit('/var/opt/carplay-research').includes('ExecStartPre='));
