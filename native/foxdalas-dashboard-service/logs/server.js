'use strict';
const net=require('net'),http=require('http'),os=require('os');
const fw=require('./firewall'),share=require('./share');
function nativeStatus(){return new Promise(resolve=>{
  let data='',done=false;const s=net.createConnection({path:'/run/carplay-research-control/control.sock'});
  function finish(v){if(done)return;done=true;s.destroy();resolve(v);}
  s.setTimeout(1500,()=>finish({available:false,reason:'Control service timeout'}));
  s.on('error',()=>finish({available:false,reason:'Control service unavailable'}));
  s.on('end',()=>finish({available:false,reason:'Incomplete response'}));
  s.on('connect',()=>s.write('{"version":1,"cmd":"status"}\n'));
  s.on('data',b=>{data+=b.toString();if(Buffer.byteLength(data)>8192)return finish({available:false});
    if(data.includes('\n')){try{finish(JSON.parse(data));}catch(_){finish({available:false});}}});
});}
function start(){
  const state=share.manager();let web=null,clients=0,chain=fw.close().catch(()=>{}),ticks=0;
  const sockets=new Set();
  async function stop(){state.stop();for(const s of sockets)s.destroy();sockets.clear();
    if(web){const old=web;web=null;await new Promise(r=>old.close(r));}await fw.close();}
  async function command(q){
    if(!q||q.version!==1)throw Error('Invalid request');
    if(q.cmd==='stop'&&Object.keys(q).sort().join(',')==='cmd,version'){await stop();return {stopped:true};}
    if(q.cmd!=='save'||Object.keys(q).sort().join(',')!=='capture,cmd,version')throw Error('Invalid request');
    const interfaces=os.networkInterfaces();
    if(!(interfaces.wlan_bridge||[]).some(a=>a.address===share.HOST&&!a.internal))throw Error('Turn on the car Wi-Fi hotspot and try Save again');
    // Validate before revoking the previous capture or opening network access.
    const validated=share.manager();validated.save(q.capture,{});
    await stop();
    const status=await nativeStatus();
    const result=state.save(q.capture,status);
    try{
      web=http.createServer(state.handler);web.maxHeadersCount=20;web.timeout=5000;
      web.on('connection',s=>{if(sockets.size>=4){s.destroy();return;}sockets.add(s);s.on('close',()=>sockets.delete(s));s.setTimeout(5000,()=>s.destroy());});
      web.on('clientError',(e,s)=>s.destroy());
      await new Promise((resolve,reject)=>{web.once('error',reject);web.listen(share.PORT,share.HOST,resolve);});
      await fw.open();return result;
    }catch(e){try{await stop();}catch(_){}throw e;}
  }
  const server=net.createServer(s=>{
    if(++clients>4){clients--;s.destroy();return;}
    let data='',done=false;const decoder=new (require('string_decoder').StringDecoder)('utf8');s.on('close',()=>clients--);s.on('error',()=>{});s.setTimeout(5000,()=>s.destroy());
    s.on('data',b=>{if(done)return;data+=decoder.write(b);
      if(Buffer.byteLength(data)>2*share.LIMIT){done=true;s.destroy();return;}
      if(!data.includes('\n'))return;done=true;
      chain=chain.then(async()=>{try{const result=await command(JSON.parse(data));s.end(JSON.stringify(Object.assign({ok:true,version:1},result))+'\n');}
        catch(e){s.end(JSON.stringify({ok:false,version:1,error:String(e.message).slice(0,160)})+'\n');}});
    });
  });
  // systemd owns the protected, tm_oap_app-only Unix socket.
  server.listen({fd:3});
  const timer=setInterval(()=>{chain=chain.then(async()=>{
    if(!state.current()){if(web)await stop();return;}
    if(++ticks%15===0){try{await fw.open();}catch(_){await stop();}}
  }).catch(()=>{});},2000);
  function exit(){clearInterval(timer);server.close();chain.then(stop).catch(()=>{}).then(()=>process.exit(0));}
  process.on('SIGTERM',exit);process.on('SIGINT',exit);
}
if(require.main===module)start();
module.exports={nativeStatus};
