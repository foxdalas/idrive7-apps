'use strict';
const SOCKET='/run/foxdalas-dashboard-logs/control.sock';
function request(q,connect=require('net').createConnection){return new Promise((resolve,reject)=>{
  const s=connect({path:SOCKET});let text='',done=false;
  function finish(e,v){if(done)return;done=true;s.destroy();e?reject(e):resolve(v);}
  s.setTimeout(8000,()=>finish(Error('Sharing service timeout')));
  s.on('error',()=>finish(Error('Sharing service unavailable')));
  s.on('end',()=>finish(Error('Incomplete sharing response')));
  s.on('connect',()=>s.write(JSON.stringify(q)+'\n'));
  s.on('data',b=>{text+=b.toString();if(text.length>2048)return finish(Error('Invalid sharing response'));
    if(!text.includes('\n'))return;
    try{const r=JSON.parse(text);if(!r.ok||r.version!==1)throw Error(r.error||'Sharing failed');finish(null,r);}catch(e){finish(e);}});
});}
function create(render,send=request,clock={setTimeout,clearTimeout,now:Date.now}){
  let url=null,message='Save diagnostics to share with your phone',timer,busy=false,epoch=0;
  function clear(){url=null;clock.clearTimeout(timer);}
  async function save(capture){if(busy)return;busy=true;const e=++epoch;clear();message='Preparing download';render();
    try{const r=await send({version:1,cmd:'save',capture});
      if(e!==epoch)return;
      if(!/^http:\/\/172\.16\.222\.97:8476\/[a-f0-9]{32}\/$/.test(r.url)||!Number.isSafeInteger(r.expires)||r.expires<=clock.now()||r.expires>clock.now()+610000)throw Error('Invalid sharing address');
      url=r.url;message='Connect phone to car Wi-Fi / Available for 10 minutes';
      timer=clock.setTimeout(()=>{clear();message='Sharing expired / Save again';render();},r.expires-clock.now());
    }catch(e2){if(e!==epoch)return;message='Sharing unavailable / '+String(e2.message).slice(0,120);}
    finally{if(e===epoch){busy=false;render();}}
  }
  async function stop(){const e=++epoch;busy=false;clear();message='Stopping sharing';render();
    try{await send({version:1,cmd:'stop'});if(e!==epoch)return;message='Sharing stopped';}
    catch(_){if(e!==epoch)return;message='Stop not confirmed / Access expires automatically';}render();
  }
  return {save,stop,url:()=>url,text:()=>url?url+' / '+message:message};
}
module.exports={request,create};
