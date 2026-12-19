'use strict';
const cp=require('child_process');
const TAG='foxdalas-dashboard-logs';
function exec(args){return new Promise((resolve,reject)=>cp.execFile('nft',args,{timeout:5000,maxBuffer:1024*1024},(e,out)=>e?reject(Error('Cannot configure hotspot access')):resolve(out)));}
async function close(run=exec){
  const text=await run(['-a','list','chain','ip','filter','input']);
  for(const line of text.split('\n')){
    const h=/# handle (\d+)\s*$/.exec(line);
    if(h&&line.includes('comment "'+TAG+'"'))await run(['delete','rule','ip','filter','input','handle',h[1]]);
  }
}
async function open(run=exec){
  await close(run);
  await run(['insert','rule','ip','filter','input','iifname','"wlan_bridge"',
    'ip','saddr','172.16.222.0/24','ip','daddr','172.16.222.97','tcp','dport','8476',
    'accept','comment','"'+TAG+'"']);
}
module.exports={open,close};
